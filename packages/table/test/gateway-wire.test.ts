// Keepalive, packs on the wire, and members rejoining while strangers hold every slot.
import { afterEach, describe, expect, it } from 'vitest';
import {
  fromBase64Url,
  MemoryStorage,
  PACK_PART,
  PACK_WINDOW,
  packHashOfBytes,
  PING_INTERVAL_MS,
  type Connection,
  type TableClient,
} from '@twentide/core';
import { MAX_HALF_OPEN, type GatewayOptions } from '../src/index.ts';
import { admit, ALICE, alice, campaign as open, key, next, presented, rawHello, rawJoin, Room, SECRET, stranger, until } from './room.ts';
import { factsOf } from '../../core/test/facts.ts';

let room: Room | null = null;
afterEach(async () => {
  await room?.close();
  room = null;
});

async function campaign(extra: Partial<GatewayOptions> = {}): ReturnType<typeof open> {
  const opened = await open(extra);
  room = opened.room;
  return opened;
}

const settle = () => new Promise((done) => setTimeout(done, 0));
const ignore = (): void => {};

function deferred(): { readonly promise: Promise<void>, readonly resolve: () => void } {
  let resolve = ignore;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function tick(r: Room, times = 1): Promise<void> {
  for (let i = 0; i < times; i++) {
    await r.clock.advance(PING_INTERVAL_MS);
    for (let j = 0; j < 5; j++) await settle();
  }
}

/** Bytes that fill one window and part of the next. */
const players = new Uint8Array(PACK_PART * (PACK_WINDOW + 3) + 100).map((_, i) => i * 7);
const secret = new Uint8Array(1000).fill(3);
const PLAYERS = packHashOfBytes(players);
const DM_ONLY = packHashOfBytes(secret);

/** A campaign pinning a player pack and a DM-only pack, with Alice admitted. */
async function withPacks(source: NonNullable<GatewayOptions['packBytes']>): Promise<{ room: Room, phone: TableClient, storage: MemoryStorage }> {
  const opened = await open({ playerPacks: new Set(['srd52']), packBytes: source }, { srd52: PLAYERS, notes: DM_ONLY });
  room = opened.room;
  const { room: r, dm } = opened;
  const storage = new MemoryStorage();
  const phone = await admit(r, dm, alice, ALICE, { packs: storage });
  return { room: r, phone, storage };
}

const library: NonNullable<GatewayOptions['packBytes']> = async (hash) => (hash === PLAYERS ? players : hash === DM_ONLY ? secret : null);

describe('keepalive', () => {
  it('keeps a quiet connection open while both sides answer', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    await tick(r, 6);
    expect(phone.connected).toBe(true);
    expect(dm.connected).toBe(true);
  });

  it('closes a connection whose phone stopped answering', async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const silent = await rawJoin(r, alice);
    await next(silent, 'view');
    await tick(r);
    expect(await next(silent, 'ping')).toMatchObject({ t: 'ping' });
    await tick(r);
    expect(await next(silent, 'ping')).toMatchObject({ t: 'ping' });
    await tick(r);
    await expect(next(silent, 'ping')).rejects.toThrow('closed');
  });

  it('lets a phone notice a table that went silent', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    let mute = false;
    const real = await r.transport.connect();
    const muted: Connection = {
      send: (bytes) => (mute ? Promise.resolve() : real.send(bytes)),
      receive: async () => {
        const bytes = await real.receive();
        return mute ? new Promise<null>(() => {}) : bytes;
      },
      close: () => real.close(),
    };
    await phone.connect(muted);
    await until(() => phone.view !== null, 'the view');
    mute = true;
    await tick(r, 3);
    expect(phone.connected).toBe(false);
  });
});

describe('packs on the wire', () => {
  it('sends a player pack in windows, and the phone checks and stores it', async () => {
    const { phone, storage } = await withPacks(library);
    await until(() => phone.packTransfers.length === 0 && phone.view !== null, 'the transfers', 5000);
    const stored = await storage.getPack(PLAYERS);
    expect(stored && packHashOfBytes(stored)).toBe(PLAYERS);
    expect(await storage.getPack(DM_ONLY)).toBeNull();
  });

  it('resumes a transfer from the last part received after a reconnection', async () => {
    let calls = 0;
    const gate = deferred();
    const { room: r, phone, storage } = await withPacks(async (hash) => {
      if (hash === PLAYERS && ++calls === 2) await gate.promise;
      return library(hash);
    });
    await until(() => phone.packTransfers[0]?.received === PACK_WINDOW, 'the first window', 5000);
    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    gate.resolve();
    await r.join(phone);
    await until(() => phone.packTransfers.length === 0, 'the rest of the pack', 5000);
    expect(phone.packTransfers).toEqual([]);
    expect(await storage.getPack(PLAYERS)).not.toBeNull();
  });

  it('serves only the packs in the connection’s view, and only to members', async () => {
    const { room: r } = await withPacks(library);
    const own = await rawJoin(r, alice);
    await next(own, 'view');
    await own.send({ p: 1, t: 'pack', hash: DM_ONLY, from: 0 });
    expect(await next(own, 'error')).toMatchObject({ code: 'pack', pack: DM_ONLY });
    await own.send({ p: 1, t: 'pack', hash: PLAYERS, from: PACK_WINDOW + 2 });
    const part = await next(own, 'pack');
    expect(part).toMatchObject({ hash: PLAYERS, part: PACK_WINDOW + 2, parts: PACK_WINDOW + 4 });
    expect(fromBase64Url(part['data'] as string)).toEqual(players.subarray((PACK_WINDOW + 2) * PACK_PART, (PACK_WINDOW + 3) * PACK_PART));

    const waiting = await rawJoin(r, stranger, SECRET);
    await waiting.send({ p: 1, t: 'pack', hash: PLAYERS, from: 0 });
    expect(await next(waiting, 'error')).toMatchObject({ code: 'waiting', pack: PLAYERS });
  });

  it('drops a pack whose bytes do not match its hash', async () => {
    const { phone, storage } = await withPacks(async (hash) => (hash === PLAYERS ? secret : null));
    await until(() => phone.packTransfers.length === 0 && phone.failedPacks.includes(PLAYERS), 'the failed transfer', 5000);
    expect(await storage.getPack(PLAYERS)).toBeNull();
  });
});

describe('a campaign after an update that changes a pack', () => {
  const older = new Uint8Array(1000).fill(1);
  const newer = new Uint8Array(1000).fill(2);
  const OLDER = packHashOfBytes(older);
  const NEWER = packHashOfBytes(newer);
  const serving = (bytes: Uint8Array): Partial<GatewayOptions> => ({
    playerPacks: new Set(['srd52']),
    packBytes: async (hash) => (hash === packHashOfBytes(bytes) ? bytes : null),
  });

  it('ends the open epoch, pins the new pack in the next one, and a phone that had the old pack fetches it', async () => {
    const storage = new MemoryStorage();
    const before = await open(serving(older), { srd52: OLDER }, storage);
    const phoneStorage = new MemoryStorage();
    const phone = await admit(before.room, before.dm, alice, ALICE, { packs: phoneStorage });
    await until(() => phone.packTransfers.length === 0, 'the old pack', 5000);
    expect(await phoneStorage.getPack(OLDER)).not.toBeNull();
    const epoch = before.room.table.at?.epoch;
    await before.room.close();

    // Another opening of the program draws other random numbers: the new epoch has an id of its own.
    room = await Room.open(presented, serving(newer), storage, { srd52: NEWER }, 3);
    expect(room.table.state.campaign.packs).toEqual({ srd52: NEWER });
    const [end, start] = (await factsOf(storage)).slice(-2);
    expect(end).toMatchObject({ epoch, system: { type: 'epochEnd' } });
    expect(start).toMatchObject({ seq: 1, system: { type: 'epochStart', packs: { srd52: NEWER } } });
    expect(start?.effects).toEqual([{ op: 'set', path: ['campaign', 'packs'], value: { srd52: NEWER }, prev: { srd52: OLDER } }]);

    const updated = room.client(alice, { packs: phoneStorage });
    expect(await room.join(updated)).toBe('member');
    await until(() => updated.view !== null && updated.packTransfers.length === 0, 'the new pack', 5000);
    expect(updated.failedPacks).toEqual([]);
    expect(await phoneStorage.getPack(NEWER)).not.toBeNull();
  });

  it('continues the open epoch when nothing changed', async () => {
    const storage = new MemoryStorage();
    const before = await open(serving(older), { srd52: OLDER }, storage);
    const epoch = before.room.table.at?.epoch;
    await before.room.close();
    room = await Room.open(presented, serving(older), storage, { srd52: OLDER });
    expect(room.table.at?.epoch).toBe(epoch);
    expect((await factsOf(storage)).filter((f) => f.system?.type === 'epochStart')).toHaveLength(1);
  });
});

describe('admission limits', () => {
  it('lets members rejoin while strangers hold every half-open slot and replay their Hello', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    const strangers = await Promise.all(Array.from({ length: MAX_HALF_OPEN }, (_, i) => rawHello(r, key(70 + i), SECRET)));
    expect(strangers.every((s) => s !== null)).toBe(true);
    expect(await rawHello(r, key(90), SECRET)).toBeNull();

    const replayed = await rawHello(r, alice);
    expect(replayed).not.toBeNull();
    expect(await r.join(phone)).toBe('member');
    await until(() => phone.view !== null && phone.connected, 'the rejoin');
  });
});
