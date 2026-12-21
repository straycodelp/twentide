// A table, its gateway and clients over the memory transport, with the real commands and the SRD pack.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import {
  Channel,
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
  type ClientOptions,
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
import { Gateway, Table, type GatewayOptions, type Processor } from '../src/index.ts';
import { GENESIS_HASH, nonceOf, render, tableKey } from './support.ts';

export { tableKey };

const packs = srdEngine.loadPacks([
  JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.14.twentide.json', import.meta.url), 'utf8')) as unknown,
]);
export const handlers = createHandlers(srdEngine, packs);
export const rules = createRulesCheck(srdEngine, packs);

export const CAMPAIGN = 'cmp_gateway';
export const SECRET = 'qr-secret';
export const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
export const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);
const root = key(1);
export const dmKey = key(3);
export const alice = key(4);
export const bob = key(5);
export const stranger = key(6);
export const ALICE = pub(key(14));
export const BOB = pub(key(15));
export const HERO = 'chr_hero0001';
export const BOBS = 'chr_bobs0001';

const genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });
const trust = openTrust(genesis, CAMPAIGN);
const authority = deriveAuthority(root.secretKey, CAMPAIGN, 0);
const grant = (holder: SigningKeyPair, caps: GrantBody['caps'], id: string) =>
  signObject<GrantBody>({ kind: 'grant', id, campaign: CAMPAIGN, holder: pub(holder), caps, issued: '2026-12-16T20:00:00Z' }, authority);
export const presented: Presented = {
  grants: [grant(tableKey, ['run-table', 'issue-lease'], 'g-table'), grant(dmKey, ['act-as-dm'], 'g-dm')],
  revocations: [],
};

const processor: Processor = ({ state, command, dice, history }) =>
  processCommand({ state, command, trust, presented, handlers, permission: matrixPermission, rules, dice, history });

export const character = (id: string, name: string) => ({
  id,
  name,
  species: 'srd52:species/human',
  background: 'srd52:background/sage',
  abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 16 },
  class: 'srd52:class/warlock',
});

/** Waits for `check` while the table and the clients exchange messages. */
export async function until(check: () => boolean, what: string, turns = 1000): Promise<void> {
  for (let i = 0; i < turns; i++) {
    if (check()) return;
    await new Promise((done) => setImmediate(done));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export const entryOf = (client: TableClient, wanted: string): OutboxEntry | undefined => client.state.outbox.find((e) => commandKey(e.command) === wanted);

export class Room {
  readonly transport = new MemoryTransport();
  readonly clients: TableClient[] = [];
  #seed = 10;

  readonly table: Table;
  readonly gateway: Gateway;
  readonly clock: ManualClock;
  readonly storage: MemoryStorage;

  constructor(table: Table, gateway: Gateway, clock: ManualClock, storage: MemoryStorage) {
    this.table = table;
    this.gateway = gateway;
    this.clock = clock;
    this.storage = storage;
    void this.#serve();
  }

  static async open(shown: Presented = presented, extra: Partial<GatewayOptions> = {}, storage = new MemoryStorage(), pins: Readonly<Record<string, string>> = { srd52: 'hash' }, seed = 2): Promise<Room> {
    const clock = new ManualClock(Date.parse('2026-12-16T20:00:00Z'));
    const table = await Table.open({
      ports: { storage, clock, random: new SeededRandom(seed) },
      campaign: CAMPAIGN,
      genesisHash: GENESIS_HASH,
      key: tableKey,
      code: 'test',
      engine: srdEngine.version,
      packs: pins,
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
      categoryOf: (type) => handlers[type]?.category,
      ...extra,
    });
    return new Room(table, gateway, clock, storage);
  }

  async #serve(): Promise<void> {
    for (;;) {
      const connection = await this.transport.accept();
      if (!connection) return;
      void this.gateway.accept(connection);
    }
  }

  client(device: SigningKeyPair, extra: Partial<Pick<ClientOptions, 'secret' | 'name' | 'packs' | 'predict'>> & { state?: ClientState } = {}): TableClient {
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

export const playerView = (client: TableClient): PlayerView => {
  const v: View | null = client.view;
  if (v?.kind !== 'player') throw new Error(`not a player view: ${v?.kind}`);
  return v;
};

/** A handshake by hand, stopped after the table's answer: what someone replaying a `Hello` gets. */
let ephemerals = 0;

/** A fresh handshake ephemeral; pass one again to replay a `Hello`. */
export const ephemeral = (): Uint8Array => new Uint8Array(32).fill(++ephemerals % 256);

export async function rawHello(r: Room, device: SigningKeyPair, secret?: string, ephemeralSecret = ephemeral()): Promise<Channel | null> {
  const connection = await r.transport.connect();
  const noise = new IKHandshake({
    initiator: true,
    prologue: utf8Encode(`table/1${CAMPAIGN}`),
    staticKey: noiseKeyPairFromSeed(device.secretKey),
    remoteStatic: noisePublicKey(tableKey.publicKey),
    ephemeralSecret,
  });
  const hello = { protocol: [1, 1], campaign: CAMPAIGN, key: pub(device), ...(secret ? { secret } : {}), known: null, outbox: 0 };
  await connection.send(noise.writeMessage1(utf8Encode(JSON.stringify(hello))));
  const second = await connection.receive();
  if (!second) return null;
  noise.readMessage2(second);
  return new Channel(connection, noise.transport(), MAX_TABLE_MESSAGE);
}

/** A connection that speaks the protocol by hand, to send what `TableClient` never would. */
export async function rawJoin(r: Room, device: SigningKeyPair, secret?: string): Promise<Channel> {
  const channel = await rawHello(r, device, secret);
  if (!channel) throw new Error('closed');
  await channel.send({ p: 1, t: 'ready' });
  return channel;
}

/** The first message from the table of type `t`. */
export async function next(channel: Channel, t: string): Promise<Record<string, unknown>> {
  for (;;) {
    const message = (await channel.receive()) as Record<string, unknown> | null;
    if (message === null) throw new Error(`closed before ${t}`);
    if (message['t'] === t) return message;
  }
}

export const signedBy = (device: SigningKeyPair, base: LogPoint) =>
  signCommand(
    { v: 1, id: { dev: pub(device), nonce: nonceOf(1) }, campaign: CAMPAIGN, type: 'setText', args: { character: HERO, field: 'notes', value: 'x' }, base, at: '2026-12-16T20:00:00Z' },
    device.secretKey,
  );

/** A campaign whose DM is connected and has added Alice and Bob as members. */
export async function campaign(extra: Partial<GatewayOptions> = {}, pins: Record<string, string> = { srd52: 'hash' }, storage = new MemoryStorage()): Promise<{ room: Room, dm: TableClient }> {
  const r = await Room.open(presented, extra, storage, pins);
  const dm = r.client(dmKey, { name: 'DM laptop' });
  expect(await r.join(dm)).toBe('member');
  await until(() => dm.view !== null, 'the DM view');
  await r.accepted(dm, 'createCampaign', { name: 'The Keep', dmName: 'Sam', packs: pins, engine: srdEngine.version, roomSecret: SECRET });
  await r.accepted(dm, 'addMember', { person: ALICE, name: 'Alice' });
  await r.accepted(dm, 'addMember', { person: BOB, name: 'Bob' });
  return { room: r, dm };
}

/** Joins a phone by QR and lets the DM admit it after comparing the codes. */
export async function admit(r: Room, dm: TableClient, device: SigningKeyPair, person: string, extra: { packs?: NonNullable<ClientOptions['packs']> } = {}): Promise<TableClient> {
  const phone = r.client(device, { secret: SECRET, name: `${person.slice(0, 4)} phone`, ...extra });
  expect(await r.join(phone)).toBe('waiting');
  await until(() => r.gateway.waiting.length > 0, 'the waiting list');
  const request = r.gateway.waiting.find((w) => w.key === pub(device));
  expect(request?.code).toBe(phone.code);
  await r.accepted(dm, 'admitDevice', { device: pub(device), person });
  await until(() => phone.admission === 'member' && phone.view !== null, 'the admission');
  return phone;
}
