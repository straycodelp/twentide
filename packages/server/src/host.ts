// One campaign's table on this machine: storage, table, gateway, and the LAN listener.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { packBytes, packHashOfBytes, parsePack } from '@twentide/core/packs';
import {
  addRotation,
  canonicalBytes,
  createHandlers,
  createRulesCheck,
  createSheetDeriver,
  srdEngine,
  history as historyOf,
  matrixPermission,
  MemoryTransport,
  openTrust,
  processCommand,
  toBase64Url,
  type Clock,
  type Connection,
  type HistoryEntry,
  type Random,
  type Storage,
} from '@twentide/core';
import { Gateway, Table, type Processor, type Renderer } from '@twentide/table';
import { genesisHashOf, keysOf, readCampaign, type CampaignRecord } from './campaign.ts';
import { createHttpServer } from './http.ts';
import { lanAddresses } from './addresses.ts';

export const DEFAULT_PORT = 8787;
export const HISTORY_LIMIT = 200;
const JOIN_VERSION = 1;

/** A pack file as read from disk, before validation. */
export interface PackFile {
  readonly id: string
  readonly visibility: string
  readonly json: unknown
}

export interface HostOptions {
  readonly storage: Storage
  readonly clock: Clock
  readonly random: Random
  readonly packs: readonly PackFile[]
  /** Version of this program, recorded in snapshots. */
  readonly code: string
  readonly appDir: string | null
  readonly port?: number
  /** Where to listen; all interfaces by default. */
  readonly listen?: string
}

/** The QR's payload. */
export interface JoinPayload {
  readonly v: number
  readonly table: string
  readonly secret: string
  readonly campaign: { readonly id: string, readonly name: string }
}

// Connections receive views through the gateway, never the table's own rendering.
const NO_RENDER: Renderer = { full: () => canonicalBytes(null), update: () => canonicalBytes(null) };

export class Host {
  readonly record: CampaignRecord;
  readonly table: Table;
  readonly gateway: Gateway;
  readonly #server: Server;
  readonly #local = new MemoryTransport();
  readonly #secret: string;
  /** The hash of each pack, by id, as `createCampaign` pins them. */
  readonly packs: Readonly<Record<string, string>>;
  readonly #history: () => Promise<HistoryEntry[]>;

  private constructor(record: CampaignRecord, table: Table, gateway: Gateway, server: Server, secret: string, packs: Readonly<Record<string, string>>, readHistory: () => Promise<HistoryEntry[]>) {
    this.record = record;
    this.packs = packs;
    this.#history = readHistory;
    this.table = table;
    this.gateway = gateway;
    this.#server = server;
    this.#secret = secret;
  }

  static async open(options: HostOptions): Promise<Host> {
    const { storage, clock, random, packs: files } = options;
    const record = await readCampaign(storage);
    if (!record) throw new Error('no campaign in this storage');
    const keys = keysOf(record);
    const trust = record.rotations.reduce(addRotation, openTrust(record.genesis, record.id));
    const packs = srdEngine.loadPacks(files.map((f) => f.json));
    const packFiles = files.map((f) => {
      const bytes = packBytes(parsePack(f.json));
      return { id: f.id, hash: packHashOfBytes(bytes), bytes };
    });
    const packHashes = Object.fromEntries(packFiles.map((f) => [f.id, f.hash]));
    const bytesByHash = new Map(packFiles.map((f) => [f.hash, f.bytes]));
    const playerPacks = new Set(files.filter((f) => f.visibility === 'players').map((f) => f.id));
    const handlers = createHandlers(packs, playerPacks);
    const rules = createRulesCheck(srdEngine, packs);
    const processor: Processor = ({ state, command, dice, history }) =>
      processCommand({ state, command, trust, presented: record.presented, handlers, permission: matrixPermission, rules, dice, history });
    const table = await Table.open({
      ports: { storage, clock, random },
      campaign: record.id,
      genesisHash: genesisHashOf(record),
      key: keys.table,
      code: options.code,
      engine: srdEngine.version,
      processor,
      render: NO_RENDER,
    });
    // A new secret each time the table opens: a QR seen at an earlier session no longer admits anyone.
    const secret = toBase64Url(await random.bytes(16));
    const gateway = await Gateway.start({
      table,
      key: keys.table,
      campaign: record.id,
      trust,
      genesis: record.genesis,
      rotations: record.rotations,
      presented: record.presented,
      secret,
      random,
      clock,
      derive: createSheetDeriver(srdEngine, packs),
      playerPacks,
      packBytes: async (hash) => bytesByHash.get(hash) ?? null,
    });
    const server = createHttpServer({ appDir: options.appDir, onConnection: (connection) => void gateway.accept(connection) });
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(options.port ?? DEFAULT_PORT, options.listen, () => done());
    });
    // The DM's history: the last entries of the whole log.
    const readHistory = async (): Promise<HistoryEntry[]> => {
      const facts = await storage.readFacts(null);
      const viewer = { person: '', isDm: true, session: 'open' as const };
      return historyOf(table.state, facts, viewer, { categoryOf: (type) => handlers[type]?.category }).slice(-HISTORY_LIMIT);
    };
    const host = new Host(record, table, gateway, server, secret, packHashes, readHistory);
    void host.#serveLocal();
    return host;
  }

  async #serveLocal(): Promise<void> {
    for (;;) {
      const connection = await this.#local.accept();
      if (!connection) return;
      void this.gateway.accept(connection);
    }
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
  }

  /** What happened at the table, oldest first. */
  history(): Promise<HistoryEntry[]> {
    return this.#history();
  }

  /** A connection to the table inside this process, for the program's own window: no network in between. */
  connectLocal(): Promise<Connection> {
    return this.#local.connect();
  }

  joinPayload(): JoinPayload {
    return { v: JOIN_VERSION, table: toBase64Url(keysOf(this.record).table.publicKey), secret: this.#secret, campaign: { id: this.record.id, name: this.record.name } };
  }

  /** The URLs to show as QR, likeliest first. */
  joinUrls(addresses: readonly string[] = lanAddresses()): string[] {
    const fragment = toBase64Url(canonicalBytes(this.joinPayload()));
    return addresses.map((address) => `http://${address}:${this.port}/#j=${fragment}`);
  }

  async stop(): Promise<void> {
    this.gateway.stop();
    await this.#local.close();
    const closed = new Promise<void>((done) => this.#server.close(() => done()));
    this.#server.closeAllConnections();
    await closed;
  }
}
