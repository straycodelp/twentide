// The table, its gateway and clients over the memory transport, with the real commands and the SRD pack.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Channel,
  ClientError,
  commandKey,
  createHandlers,
  createRulesCheck,
  createSheetDeriver,
  deriveAuthority,
  srdEngine,
  IKHandshake,
  makeGenesis,
  ManualClock,
  matrixPermission,
  MAX_TABLE_MESSAGE,
  MemoryStorage,
  MemoryTransport,
  newClientState,
  noiseKeyPairFromSeed,
  noisePublicKey,
  openTrust,
  processCommand,
  SeededRandom,
  signCommand,
  signingKeyFromSeed,
  signObject,
  TableClient,
  toBase64Url,
  utf8Encode,
  type ClientState,
  type CommandResult,
  type GrantBody,
  type LogPoint,
  type OutboxEntry,
  type PlayerView,
  type Presented,
  type SigningKeyPair,
  type View,
} from '@twentide/core';
import { Gateway, Table, type Processor } from '../src/index.ts';
import { GENESIS_HASH, render, tableKey } from './support.ts';

const packs = srdEngine.loadPacks([
  JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1.twentide.json', import.meta.url), 'utf8')) as unknown,
]);
const handlers = createHandlers(packs);
const rules = createRulesCheck(srdEngine, packs);

const CAMPAIGN = 'cmp_gateway';
const SECRET = 'qr-secret';
const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);
const root = key(1);
const dmKey = key(3);
const alice = key(4);
const bob = key(5);
const stranger = key(6);
const ALICE = pub(key(14));
const BOB = pub(key(15));
const HERO = 'chr_hero0001';
const BOBS = 'chr_bobs0001';

const genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });
const trust = openTrust(genesis, CAMPAIGN);
const authority = deriveAuthority(root.secretKey, CAMPAIGN, 0);
const grant = (holder: SigningKeyPair, caps: GrantBody['caps'], id: string) =>
  signObject<GrantBody>({ kind: 'grant', id, campaign: CAMPAIGN, holder: pub(holder), caps, issued: '2026-12-16T20:00:00Z' }, authority);
const presented: Presented = {
  grants: [grant(tableKey, ['run-table', 'issue-lease'], 'g-table'), grant(dmKey, ['act-as-dm'], 'g-dm')],
  revocations: [],
};

const processor: Processor = ({ state, command, dice, history }) =>
  processCommand({ state, command, trust, presented, handlers, permission: matrixPermission, rules, dice, history });

const character = (id: string, name: string) => ({
  id,
  name,
  species: 'srd52:species/human',
  background: 'srd52:background/sage',
  abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 16 },
  class: 'srd52:class/warlock',
});

/** Waits for `check` while the table and the clients exchange messages. */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const entryOf = (client: TableClient, wanted: string): OutboxEntry | undefined => client.state.outbox.find((e) => commandKey(e.command) === wanted);

class Room {

  readonly transport = new MemoryTransport();
  readonly clients: TableClient[] = [];
  #seed = 10;

  readonly table: Table;
  readonly gateway: Gateway;
  readonly clock: ManualClock;

  constructor(table: Table, gateway: Gateway, clock: ManualClock) {
    this.table = table;
    this.gateway = gateway;
    this.clock = clock;
    void this.#serve();
  }

  static async open(shown: Presented = presented): Promise<Room> {
    const clock = new ManualClock(Date.parse('2026-12-16T20:00:00Z'));
    const table = await Table.open({
      ports: { storage: new MemoryStorage(), clock, random: new SeededRandom(2) },
      campaign: CAMPAIGN,
      genesisHash: GENESIS_HASH,
      key: tableKey,
      code: 'test',
      engine: srdEngine.version,
      processor,
      render,
    });
    const gateway = await Gateway.start({
      table,
      key: tableKey,
      campaign: CAMPAIGN,
      trust,
      genesis,
      rotations: [],
      presented: shown,
      secret: SECRET,
      random: new SeededRandom(3),
      clock,
      derive: createSheetDeriver(srdEngine, packs),
      playerPacks: new Set(['srd52']),
    });
    return new Room(table, gateway, clock);
  }

  async #serve(): Promise<void> {
    for (;;) {
      const connection = await this.transport.accept();
      if (!connection) return;
      void this.gateway.accept(connection);
    }
  }

  client(device: SigningKeyPair, extra: { secret?: string, name?: string, state?: ClientState } = {}): TableClient {
    const { state, ...rest } = extra;
    const client = new TableClient(state ?? newClientState(CAMPAIGN, pub(tableKey)), {
      key: device,
      random: new SeededRandom(this.#seed++),
      clock: this.clock,
      ...rest,
    });
    this.clients.push(client);
    return client;
  }

  async join(client: TableClient): Promise<'member' | 'waiting'> {
    return client.connect(await this.transport.connect());
  }

  /** Submits a command and waits for its outcome. */
  async send(client: TableClient, type: string, args: Record<string, unknown>): Promise<OutboxEntry> {
    const command = await client.submit(type, args);
    const k = commandKey(command);
    await until(() => {
      const entry = entryOf(client, k);
      return entry?.result !== undefined || entry?.dropped !== undefined;
    }, `the outcome of ${type}`);
    const entry = entryOf(client, k);
    if (!entry) throw new Error('lost from the outbox');
    return entry;
  }

  async accepted(client: TableClient, type: string, args: Record<string, unknown>): Promise<CommandResult> {
    const entry = await this.send(client, type, args);
    expect(entry.result, `${type}: ${JSON.stringify(entry.dropped ?? entry.result)}`).toMatchObject({ status: 'accepted' });
    return entry.result as CommandResult;
  }

  async close(): Promise<void> {
    for (const client of this.clients) await client.close().catch(() => {});
    this.gateway.stop();
    await this.transport.close();
  }
}

const playerView = (client: TableClient): PlayerView => {
  const v: View | null = client.view;
  if (v?.kind !== 'player') throw new Error(`not a player view: ${v?.kind}`);
  return v;
};

/** A handshake by hand, stopped after the table's answer: what someone replaying a `Hello` gets. */
async function rawHello(r: Room, device: SigningKeyPair, secret?: string): Promise<Channel | null> {
  const connection = await r.transport.connect();
  const noise = new IKHandshake({
    initiator: true,
    prologue: utf8Encode(`twentide/1${CAMPAIGN}`),
    staticKey: noiseKeyPairFromSeed(device.secretKey),
    remoteStatic: noisePublicKey(tableKey.publicKey),
    ephemeralSecret: new Uint8Array(32).fill(77),
  });
  const hello = { protocol: [1, 1], campaign: CAMPAIGN, key: pub(device), ...(secret ? { secret } : {}), known: null, outbox: 0 };
  await connection.send(noise.writeMessage1(utf8Encode(JSON.stringify(hello))));
  const second = await connection.receive();
  if (!second) return null;
  noise.readMessage2(second);
  return new Channel(connection, noise.transport(), MAX_TABLE_MESSAGE);
}

/** A connection that speaks the protocol by hand, to send what `TableClient` never would. */
async function rawJoin(r: Room, device: SigningKeyPair, secret?: string): Promise<Channel> {
  const channel = await rawHello(r, device, secret);
  if (!channel) throw new Error('closed');
  await channel.send({ p: 1, t: 'ready' });
  return channel;
}

/** The first message from the table of type `t`. */
async function next(channel: Channel, t: string): Promise<Record<string, unknown>> {
  for (;;) {
    const message = (await channel.receive()) as Record<string, unknown> | null;
    if (message === null) throw new Error(`closed before ${t}`);
    if (message['t'] === t) return message;
  }
}

const signedBy = (device: SigningKeyPair, base: LogPoint) =>
  signCommand(
    { v: 1, id: { dev: pub(device), n: 1 }, campaign: CAMPAIGN, type: 'setText', args: { character: HERO, field: 'notes', value: 'x' }, base, at: '2026-12-16T20:00:00Z' },
    device.secretKey,
  );

let room: Room | null = null;
afterEach(async () => {
  await room?.close();
  room = null;
});

/** A campaign whose DM is connected and has added Alice and Bob as members. */
async function campaign(): Promise<{ room: Room, dm: TableClient }> {
  room = await Room.open();
  const dm = room.client(dmKey, { name: 'DM laptop' });
  expect(await room.join(dm)).toBe('member');
  const r = room;
  await until(() => dm.view !== null, 'the DM view');
  await r.accepted(dm, 'createCampaign', { name: 'The Keep', dmName: 'Sam', packs: { srd52: 'hash' }, engine: srdEngine.version, roomSecret: SECRET });
  await r.accepted(dm, 'addMember', { person: ALICE, name: 'Alice' });
  await r.accepted(dm, 'addMember', { person: BOB, name: 'Bob' });
  return { room: r, dm };
}

/** Joins a phone by QR and lets the DM admit it after comparing the codes. */
async function admit(r: Room, dm: TableClient, device: SigningKeyPair, person: string): Promise<TableClient> {
  const phone = r.client(device, { secret: SECRET, name: `${person.slice(0, 4)} phone` });
  expect(await r.join(phone)).toBe('waiting');
  await until(() => r.gateway.waiting.length > 0, 'the waiting list');
  const request = r.gateway.waiting.find((w) => w.key === pub(device));
  expect(request?.code).toBe(phone.code);
  await r.accepted(dm, 'admitDevice', { device: pub(device), person });
  await until(() => phone.admission === 'member' && phone.view !== null, 'the admission');
  return phone;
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
    expect(await r.table.read((state) => state.dedup[pub(bob)])).toBeUndefined();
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

  it('keeps at most eight requests waiting', async () => {
    const { room: r } = await campaign();
    const phones = Array.from({ length: 8 }, (_, i) => r.client(key(40 + i), { secret: SECRET }));
    for (const phone of phones) expect(await r.join(phone)).toBe('waiting');
    await until(() => r.gateway.waiting.length === 8, 'eight requests');
    await expect(r.join(r.client(key(60), { secret: SECRET }))).rejects.toMatchObject({ code: 'closed' });
    expect(r.gateway.waiting).toHaveLength(8);
  });

  it("lets a member's newer handshake replace a replayed one", async () => {
    const { room: r, dm } = await campaign();
    await admit(r, dm, alice, ALICE);
    const replayed = await rawHello(r, alice);
    const own = await rawHello(r, alice);
    if (!replayed || !own) throw new Error('not answered');
    expect(await replayed.receive()).toBeNull();
    await own.send({ p: 1, t: 'ready' });
    expect(await next(own, 'view')).toMatchObject({ view: { kind: 'player' } });
    await own.close();
  });

  it('lets the DM refuse a waiting device', async () => {
    const { room: r } = await campaign();
    const phone = r.client(stranger, { secret: SECRET });
    expect(await r.join(phone)).toBe('waiting');
    await until(() => r.gateway.waiting.length === 1, 'the waiting list');
    r.gateway.refuse(pub(stranger));
    await until(() => !phone.connected, 'the refusal');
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

    // A phone that lost its data starts above every counter the table recorded.
    await again.close();
    const fresh = r.client(alice);
    await r.join(fresh);
    expect(fresh.state.next).toBeGreaterThan(offline.id.n);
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
