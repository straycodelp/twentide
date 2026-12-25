// The table, its gateway and clients over the memory transport, with the real commands and the SRD pack.
import { afterEach, describe, expect, it } from 'vitest';
import {
  ClientError,
  commandKey,
  MemoryStorage,
  newClientState,
  SeededRandom,
  TableClient,
  type ClientState,
  type Command,
  type Effect,
  type Fact,
  type Json,
} from '@twentide/core';
import {
  admit,
  ALICE,
  alice,
  BOB,
  bob,
  BOBS,
  campaign as open,
  character,
  dmKey,
  entryOf,
  HERO,
  key,
  next,
  playerView,
  presented,
  pub,
  ephemeral,
  rawHello,
  rawJoin,
  Room,
  SECRET,
  signedBy,
  stranger,
  tableKey,
  until,
} from './room.ts';
import { MAX_SILENT } from '../src/gateway.ts';
import { factsOf } from '../../core/test/facts.ts';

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

describe('a table on the LAN', () => {
  it('two phones join by QR, the DM admits them and builds their characters; a level waits for the DM', async () => {
    const { room: r, dm } = await campaign();
    const alicePhone = await admit(r, dm, alice, ALICE);
    const bobPhone = await admit(r, dm, bob, BOB);
    expect(r.gateway.waiting).toEqual([]);

    await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
    await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
    await r.accepted(dm, 'createCharacter', character(BOBS, 'Bram'));
    await r.accepted(dm, 'assignCharacter', { character: BOBS, person: BOB });
    await until(() => Object.keys(playerView(alicePhone).characters).length === 2, "Alice's characters");
    await until(() => Object.keys(playerView(bobPhone).characters).length === 2, "Bob's characters");

    const mine = playerView(alicePhone);
    expect(mine.me).toMatchObject({ person: ALICE, characters: [HERO] });
    expect(mine.characters[HERO]).toHaveProperty('abilities');
    expect(mine.characters[BOBS]).not.toHaveProperty('abilities');
    expect(mine.characters[BOBS]).toMatchObject({ name: 'Bram' });
    expect(playerView(bobPhone).characters[HERO]).not.toHaveProperty('abilities');
    expect(dm.view?.kind).toBe('dm');

    const level = await r.send(alicePhone, 'gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    expect(level.result?.status).toBe('pending');
    const k = commandKey(level.command);
    await until(() => dm.view?.kind === 'dm' && dm.view.state.pending[k] !== undefined, 'the request on the DM side');
    expect(playerView(alicePhone).pending[k]).toBeDefined();
    expect(playerView(bobPhone).pending[k]).toBeUndefined();

    await r.accepted(dm, 'approve', { command: k });
    await until(() => entryOf(alicePhone, k)?.result?.status === 'accepted', 'the approval');
    await until(() => playerView(alicePhone).pending[k] === undefined, 'the approval in the view');
    expect(playerView(alicePhone).characters[HERO]).toMatchObject({ classes: [{ levels: 2 }] });
  });

  it("an item not identified reaches no phone, in the items or in the numbers of a sheet", async () => {
    const { room: r, dm } = await campaign();
    const alicePhone = await admit(r, dm, alice, ALICE);
    const bobPhone = await admit(r, dm, bob, BOB);
    await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
    await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
    const ring = { character: HERO, instance: 'itm_ring00001' };
    await r.accepted(dm, 'addItem', { character: HERO, id: ring.instance, item: 'srd52:item/ring-of-protection', shownAs: 'srd52:item/dagger', quantity: 1 });
    await r.accepted(dm, 'equip', ring);
    await r.accepted(dm, 'attune', ring);
    const attuned = (phone: TableClient): boolean => JSON.stringify(playerView(phone).characters[HERO] ?? null).includes('"attuned":true');
    await until(() => attuned(alicePhone), 'the item');
    // Dexterity 14: 12, and 13 with the ring.
    await until(() => (playerView(bobPhone).characters[HERO] as { ac?: number } | undefined)?.ac === 12, 'the armor class');
    for (const phone of [alicePhone, bobPhone]) expect(JSON.stringify(playerView(phone))).not.toContain('ring-of-protection');

    await r.accepted(dm, 'identifyItem', ring);
    await until(() => (playerView(bobPhone).characters[HERO] as { ac?: number } | undefined)?.ac === 13, 'the ring in the numbers');
    expect(JSON.stringify(playerView(alicePhone))).toContain('ring-of-protection');
  });

  it('turns away a device without the QR secret, with the wrong one, or of another campaign', async () => {
    const { room: r } = await campaign();
    await expect(r.join(r.client(stranger))).rejects.toMatchObject({ code: 'refused' });
    await expect(r.join(r.client(stranger, { secret: 'guess' }))).rejects.toMatchObject({ code: 'refused' });
    const elsewhere = new TableClient(newClientState('cmp_other', pub(tableKey)), { key: stranger, random: new SeededRandom(99), clock: r.clock, secret: SECRET });
    await expect(elsewhere.connect(await r.transport.connect())).rejects.toBeInstanceOf(ClientError);
    expect(r.gateway.waiting).toEqual([]);
  });

  it('drops commands from a waiting device and commands signed by another device', async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const base = dm.view?.at;
    if (!base) throw new Error('no view');

    const waiting = await rawJoin(r, stranger, SECRET);
    await waiting.send({ p: 1, t: 'submit', commands: [signedBy(stranger, base)] });
    expect(await next(waiting, 'error')).toMatchObject({ code: 'waiting' });

    const member = await rawJoin(r, alice);
    await next(member, 'view');
    const relayed = signedBy(bob, base);
    await member.send({ p: 1, t: 'submit', commands: [relayed] });
    expect(await next(member, 'error')).toMatchObject({ code: 'device', command: commandKey(relayed) });
    expect(await r.storage.commandFacts(commandKey(relayed))).toEqual([]);
    await waiting.close();
    await member.close();
  });

  it('a phone turns away a table that does not hold the campaign', async () => {
    room = await Room.open({ grants: presented.grants.filter((g) => g.body.holder !== pub(tableKey)), revocations: [] });
    const dm = room.client(dmKey);
    await expect(room.join(dm)).rejects.toMatchObject({ code: 'table' });
    expect(dm.connected).toBe(false);
    expect(dm.state.genesis).toBeNull();
  });

  it('answers strangers more slowly after each abandoned handshake, and resets on an admission', async () => {
    const { room: r, dm } = await campaign();
    const silent = await rawHello(r, stranger, SECRET);
    expect(silent).not.toBeNull();
    await r.clock.advance(30_000);
    await until(() => r.gateway.alerts.attempts === 1, 'the abandoned handshake');

    let answered = false;
    const phone = r.client(alice, { secret: SECRET });
    const joining = r.join(phone).then((admission) => {
      answered = true;
      return admission;
    });
    await new Promise((done) => setTimeout(done, 20));
    expect(answered).toBe(false);
    await r.clock.advance(1000);
    expect(await joining).toBe('waiting');

    await r.accepted(dm, 'admitDevice', { device: pub(alice), person: ALICE });
    await until(() => phone.admission === 'member', 'the admission');
    expect(await r.join(r.client(bob, { secret: SECRET }))).toBe('waiting');
    expect(r.gateway.alerts).toMatchObject({ attempts: 1, suspicious: false });
  });

  /** A phone joins after `wait`, is turned away, and has left. */
  async function comeAndGo(r: Room, wait: number): Promise<void> {
    const before = r.gateway.alerts.attempts;
    const joining = r.join(r.client(alice, { secret: SECRET }));
    await new Promise((done) => setTimeout(done, 20));
    if (wait > 0) await r.clock.advance(wait);
    expect(await joining).toBe('waiting');
    await until(() => r.gateway.waiting.length === 1, 'the request');
    r.gateway.refuse(pub(alice));
    await until(() => r.gateway.alerts.attempts === before + 1, 'the phone gone');
  }

  async function answeredAfter(r: Room, wait: number): Promise<boolean> {
    let answered = false;
    void r.join(r.client(bob, { secret: SECRET })).then(() => {
      answered = true;
    });
    await new Promise((done) => setTimeout(done, 20));
    await r.clock.advance(wait);
    await new Promise((done) => setTimeout(done, 20));
    return answered;
  }

  it('a phone that comes back a few times slows itself, not the others', async () => {
    const { room: r } = await campaign();
    for (const wait of [0, 1000, 2000]) await comeAndGo(r, wait);
    expect(await answeredAfter(r, 1000)).toBe(true);
  });

  it('a phone that comes back again and again slows everyone', async () => {
    const { room: r } = await campaign();
    for (const wait of [0, 1000, 2000, 4000, 8000]) await comeAndGo(r, wait);
    expect(await answeredAfter(r, 1000)).toBe(false);
  });

  it('forgives an abandoned handshake after a quiet half minute', async () => {
    const { room: r } = await campaign();
    expect(await rawHello(r, stranger, SECRET)).not.toBeNull();
    await r.clock.advance(30_000);
    await until(() => r.gateway.alerts.attempts === 1, 'the abandoned handshake');
    await r.clock.advance(30_000);
    expect(await r.join(r.client(alice, { secret: SECRET }))).toBe('waiting');
  });

  it('keeps at most eight requests waiting', async () => {
    const { room: r } = await campaign();
    const phones = Array.from({ length: 8 }, (_, i) => r.client(key(40 + i), { secret: SECRET }));
    for (const phone of phones) expect(await r.join(phone)).toBe('waiting');
    await until(() => r.gateway.waiting.length === 8, 'eight requests');
    const ninth = r.client(key(60), { secret: SECRET });
    await r.join(ninth);
    await until(() => !ninth.connected, 'the ninth turned away');
    expect(ninth.closedBy).toBe('full');
    expect(r.gateway.alerts.attempts).toBe(0);
    expect(r.gateway.waiting).toHaveLength(8);
  });

  it("ignores a replayed member's Hello, and lets a newer handshake replace an older one", async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const secret = ephemeral();
    const own = await rawHello(r, alice, undefined, secret);
    if (!own) throw new Error('not answered');
    // The same first message again, as anyone on the network could send it: no answer, and the handshake stands.
    expect(await rawHello(r, alice, undefined, secret)).toBeNull();
    await own.send({ p: 1, t: 'ready' });
    expect(await next(own, 'view')).toMatchObject({ view: { kind: 'player' } });
    await own.close();

    const older = await rawHello(r, alice);
    const newer = await rawHello(r, alice);
    if (!older || !newer) throw new Error('not answered');
    expect(await older.receive()).toBeNull();
    await newer.send({ p: 1, t: 'ready' });
    expect(await next(newer, 'view')).toMatchObject({ view: { kind: 'player' } });
    await newer.close();
  });

  it('lets a device in however many connections stay silent, at the cost of the oldest', async () => {
    const { room: r } = await campaign();
    const silent = [];
    for (let i = 0; i < MAX_SILENT; i++) silent.push(await r.transport.connect());
    expect(await r.join(r.client(alice, { secret: SECRET }))).toBe('waiting');
    expect(await silent[0]!.receive()).toBeNull();
    const second = silent[1]!.receive();
    expect(await Promise.race([second, new Promise((done) => setTimeout(done, 50, 'open'))])).toBe('open');
  });

  it('with a new secret takes no request made with the old one, and keeps members and who is waiting', async () => {
    const { room: r, dm } = await campaign();
    const member = await admit(r, dm, alice, ALICE);
    expect(await r.join(r.client(bob, { secret: SECRET }))).toBe('waiting');
    r.gateway.renewSecret('another');
    await expect(r.join(r.client(stranger, { secret: SECRET }))).rejects.toBeInstanceOf(ClientError);
    expect(await r.join(r.client(stranger, { secret: 'another' }))).toBe('waiting');
    await until(() => r.gateway.waiting.length === 2, 'both requests');
    expect(member.connected).toBe(true);
    await member.close();
    expect(await r.join(r.client(alice))).toBe('member');
  });

  it('lets the DM refuse a waiting device', async () => {
    const { room: r } = await campaign();
    const phone = r.client(stranger, { secret: SECRET });
    expect(await r.join(phone)).toBe('waiting');
    await until(() => r.gateway.waiting.length === 1, 'the waiting list');
    r.gateway.refuse(pub(stranger));
    await until(() => !phone.connected, 'the refusal');
    expect(phone.closedBy).toBe('refused');
    expect(r.gateway.waiting).toEqual([]);
    expect(phone.view).toBeNull();
  });

  it('resubmits the outbox after a reconnection, answers a duplicate from the log, and keeps counters fresh', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
    await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });

    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    const offline = await phone.submit('setText', { character: HERO, field: 'notes', value: 'Owes the innkeeper.' });
    expect(entryOf(phone, commandKey(offline))?.result).toBeUndefined();
    await r.join(phone);
    await until(() => entryOf(phone, commandKey(offline))?.result !== undefined, 'the resubmitted command');
    expect(entryOf(phone, commandKey(offline))?.result?.status).toBe('accepted');

    // The same state, as if the answer had been lost: the table answers from its log, not twice.
    const lost: ClientState = { ...phone.state, outbox: phone.state.outbox.map(({ result: _result, ...e }) => e) };
    await phone.close();
    const again = r.client(alice, { state: lost });
    await r.join(again);
    await until(() => entryOf(again, commandKey(offline))?.result !== undefined, 'the duplicate answer');
    const notes = await r.table.read((state) => state.characters[HERO]);
    expect(notes).toMatchObject({ text: { notes: 'Owes the innkeeper.' } });
  });

  it('tells a phone that its request was denied, also when it was away at the time', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
    await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
    await until(() => playerView(phone).me.characters.length === 1, "Alice's character");
    const ask = async (): Promise<string> => commandKey((await r.send(phone, 'gainLevel', { character: HERO, class: 'srd52:class/warlock' })).command);

    const first = await ask();
    // A decision fact records the final status of the command it resolves.
    expect((await r.send(dm, 'deny', { command: first, reason: 'Not yet.' })).result?.status).toBe('rejected');
    await until(() => entryOf(phone, first)?.result?.status === 'rejected', 'the refusal');
    expect(entryOf(phone, first)?.result?.reasons?.[0]?.code).toBe('denied');

    const second = await ask();
    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    await r.accepted(dm, 'approve', { command: second });
    await r.join(phone);
    await until(() => entryOf(phone, second)?.result?.status === 'accepted', 'the outcome after the reconnection');
  });

  it('after an update the DM undoes a hit and a creation recorded in an older format', async () => {
    const { room: before, dm: oldDm } = await campaign();
    await before.accepted(oldDm, 'createCharacter', character(HERO, 'Vex'));
    await before.accepted(oldDm, 'createCharacter', character(BOBS, 'Mar'));
    await before.accepted(oldDm, 'applyDamage', { character: HERO, amount: 3 });
    const log = await factsOf(before.storage);
    await before.close();

    // The same log as the first build wrote it: characters without the fields of format 2.
    const storage = new MemoryStorage();
    for (const fact of log) {
      const effects = fact.effects.map((e): Effect => {
        if (e.op !== 'put' || e.path[0] !== 'characters') return e;
        const { effects: _effects, overrides: _overrides, arms: _arms, ...value } = e.value as Record<string, Json>;
        return { ...e, value };
      });
      await storage.append({ ...fact, sv: 1, effects });
    }
    room = await Room.open(presented, {}, storage);
    // The first client of a room would draw the nonces the old one used.
    room.client(stranger);
    const dm = room.client(dmKey);
    await room.join(dm);
    await until(() => dm.view !== null, 'the DM view');
    const keyOf = (type: string, nth = 0): string => {
      const { command } = log.filter((f) => f.command?.type === type)[nth] as Fact;
      return commandKey(command as Command);
    };
    expect(room.table.state.characters[HERO]?.hp.damage).toBe(3);
    await room.accepted(dm, 'undo', { command: keyOf('applyDamage') });
    expect(room.table.state.characters[HERO]?.hp.damage).toBe(0);
    await room.accepted(dm, 'undo', { command: keyOf('createCharacter', 1) });
    expect(Object.keys(room.table.state.characters)).toEqual([HERO]);
    expect((await room.send(dm, 'undo', { command: keyOf('applyDamage') })).result?.reasons).toEqual([{ code: 'alreadyUndone' }]);
  });

  it('tells every device that it pauses, and they keep what they show', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    const shown = phone.view;
    await r.gateway.pause();
    await until(() => !phone.connected && !dm.connected, 'the pause');
    expect([phone.closedBy, dm.closedBy]).toEqual(['paused', 'paused']);
    expect(phone.view).toBe(shown);
    expect(r.table.closed).toBe(false);
  });

  it('drops a revoked device and closes every session at the end of the table', async () => {
    const { room: r, dm } = await campaign();
    const alicePhone = await admit(r, dm, alice, ALICE);
    const bobPhone = await admit(r, dm, bob, BOB);

    await r.accepted(dm, 'revokeDevice', { device: pub(bob) });
    await until(() => !bobPhone.connected, 'the revocation');
    await expect(r.join(r.client(bob))).rejects.toMatchObject({ code: 'refused' });

    await r.accepted(dm, 'closeTable', {});
    await until(() => !alicePhone.connected && !dm.connected, 'the end of the table');
    expect(r.table.closed).toBe(true);
  });
});
