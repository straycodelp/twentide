// Who stays connected, and what a phone keeps, when the table changes around it.
import { afterEach, describe, expect, it } from 'vitest';
import {
  commandKey,
  deriveAuthority,
  MAX_COMMANDS_PER_SUBMIT,
  newClientState,
  signingKeyFromSeed,
  signObject,
  STALE_VIEW_MS,
  type Command,
  type Rotation,
  type RotationBody,
} from '@twentide/core';
import { DEVICE_INPUT_PER_SECOND, WAITING_TIMEOUT_MS } from '../src/index.ts';
import {
  admit,
  ALICE,
  alice,
  BOB,
  bob,
  BOBS,
  CAMPAIGN,
  campaign as open,
  entryOf,
  character,
  HERO,
  next,
  playerView,
  pub,
  rawHello,
  rawJoin,
  Room,
  SECRET,
  signedBy,
  stranger,
  tableKey,
  until,
} from './room.ts';
import { nonceOf } from './support.ts';

/** A signature over another id: it costs the table a signature check in its queue. */
const forged = (n: number): Command => ({ ...signedBy(alice, { epoch: 'E', seq: 1 }), id: { dev: pub(alice), nonce: nonceOf(1000 + n) } });

let room: Room | null = null;
afterEach(async () => {
  await room?.close();
  room = null;
});

async function campaign(): ReturnType<typeof open> {
  const opened = await open();
  room = opened.room;
  return opened;
}

/** Alice and Bob admitted, each with a character the other sees during the session. */
async function party() {
  const { room: r, dm } = await campaign();
  const alicePhone = await admit(r, dm, alice, ALICE);
  const bobPhone = await admit(r, dm, bob, BOB);
  await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
  await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
  await r.accepted(dm, 'createCharacter', character(BOBS, 'Bram'));
  await r.accepted(dm, 'assignCharacter', { character: BOBS, person: BOB });
  await until(() => BOBS in playerView(alicePhone).characters, "Bob's character on Alice's phone");
  return { r, dm, alicePhone, bobPhone };
}

describe('the end of a session', () => {
  it('sends each player the view outside a session, which drops the others', async () => {
    const { r, dm, alicePhone } = await party();
    await r.accepted(dm, 'closeTable', {});
    await until(() => !alicePhone.connected, 'the end of the table');
    expect(Object.keys(playerView(alicePhone).characters)).toEqual([HERO]);
  });

  it('a phone that did not hear the close drops the others itself after a day', async () => {
    const { r, alicePhone } = await party();
    await alicePhone.close();
    await r.clock.advance(STALE_VIEW_MS - 1000);
    await alicePhone.forgetOthersIfStale();
    expect(Object.keys(playerView(alicePhone).characters)).toContain(BOBS);
    await r.clock.advance(2000);
    await alicePhone.forgetOthersIfStale();
    expect(Object.keys(playerView(alicePhone).characters)).toEqual([HERO]);
  });
});

describe('who may stay', () => {
  it('a member removed from the campaign is disconnected and cannot come back', async () => {
    const { r, dm, alicePhone } = await party();
    await r.accepted(dm, 'removeMember', { person: ALICE });
    await until(() => !alicePhone.connected, 'the removal');
    await expect(r.join(r.client(alice, { state: alicePhone.state }))).rejects.toMatchObject({ code: 'refused' });
    await expect(r.join(r.client(alice, { secret: SECRET }))).rejects.toMatchObject({ code: 'refused' });
  });

  it('a phone that kept a newer authority does not trust a table of the replaced one', async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const root = signingKeyFromSeed(new Uint8Array(32).fill(1));
    const rotation: Rotation = signObject<RotationBody>(
      {
        kind: 'rotation',
        campaign: CAMPAIGN,
        old: pub(deriveAuthority(root.secretKey, CAMPAIGN, 0)),
        new: pub(deriveAuthority(root.secretKey, CAMPAIGN, 1)),
        counter: 1,
        after: { epoch: 'ep_x', seq: 1, hash: 'h' },
        grants: [],
      },
      root,
    );
    const state = { ...newClientState(CAMPAIGN, pub(tableKey)), rotations: [rotation] };
    await expect(r.join(r.client(alice, { state }))).rejects.toMatchObject({ code: 'table' });
  });
});

describe('decisions', () => {
  it("answers a player's pending undo when the DM approves it, and the level is taken back once", async () => {
    const { r, dm, alicePhone } = await party();
    const level = await r.send(alicePhone, 'gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    expect(level.result).toMatchObject({ status: 'pending' });
    await r.accepted(dm, 'approve', { command: commandKey(level.command) });
    const undo = await r.send(alicePhone, 'undo', { command: commandKey(level.command) });
    expect(undo.result).toMatchObject({ status: 'pending' });
    await r.accepted(dm, 'approve', { command: commandKey(undo.command) });
    await until(() => entryOf(alicePhone, commandKey(undo.command))?.result?.status === 'accepted', 'the answer to the undo');
    await until(() => playerView(alicePhone).pending[commandKey(undo.command)] === undefined, 'the pending undo to clear');
    const again = await r.send(dm, 'undo', { command: commandKey(level.command) });
    expect(again.result).toMatchObject({ status: 'rejected', reasons: [{ code: 'alreadyUndone' }] });
  });
});

describe('what a device may ask', () => {
  it('commands past the per-device limit are refused before they reach the table', async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const channel = await rawJoin(r, alice);
    await next(channel, 'view');
    const total = DEVICE_INPUT_PER_SECOND + 4;
    for (let sent = 0; sent < total; sent += MAX_COMMANDS_PER_SUBMIT) {
      const count = Math.min(MAX_COMMANDS_PER_SUBMIT, total - sent);
      await channel.send({ p: 1, t: 'submit', commands: Array.from({ length: count }, (_, i) => forged(sent + i + 1)) });
    }
    const codes: string[] = [];
    while (codes.length < total) codes.push(String((await next(channel, 'error'))['code']));
    expect(codes.filter((c) => c === 'signature')).toHaveLength(DEVICE_INPUT_PER_SECOND);
    expect(codes.filter((c) => c === 'rateLimited')).toHaveLength(4);
    await channel.close();
  });

  it('a request the DM does not answer expires, and counts as abandoned', async () => {
    const { room: r } = await campaign();
    const phone = r.client(stranger, { secret: SECRET });
    expect(await r.join(phone)).toBe('waiting');
    await until(() => r.gateway.waiting.length === 1, 'the waiting list');
    await r.clock.advance(WAITING_TIMEOUT_MS);
    await until(() => !phone.connected, 'the expiry');
    expect(phone.closedBy).toBe('expired');
    expect(r.gateway.waiting).toEqual([]);
    expect(r.gateway.alerts.attempts).toBe(1);
  });

  it('a device admitted before it finished joining enters admitted', async () => {
    const { room: r, dm } = await campaign();
    const channel = await rawHello(r, stranger, SECRET);
    if (!channel) throw new Error('closed');
    await r.accepted(dm, 'admitDevice', { device: pub(stranger), person: ALICE });
    await channel.send({ p: 1, t: 'ready' });
    await next(channel, 'admitted');
    expect((await next(channel, 'view'))['view']).toBeDefined();
    expect(r.gateway.waiting).toEqual([]);
    await channel.close();
  });
});
