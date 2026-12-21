// One campaign's table on this machine: storage, table, gateway, and the LAN listener.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { packBytes, packHashOfBytes, parseAnyPack, type Skipped } from '@twentide/core/packs';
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
  removedMonsters,
  toBase64Url,
  type Clock,
  type Connection,
  type HistoryEntry,
  type RemovedMonster,
  type Random,
  type Storage,
} from '@twentide/core';
import { Gateway, Table, type Processor, type Renderer } from '@twentide/table';
import { genesisHashOf, openKeys, readCampaign, type CampaignKeys, type CampaignRecord } from './campaign.ts';
import { createHttpServer } from './http.ts';
import { lanAddresses } from './addresses.ts';
import { addedPacks, AddPackError, checkPackFile, checkRemoval, dropPack, keepPack, type CheckedPack, type PackFile } from './packs.ts';
import { keepSecret, openingSecret } from './join-secret.ts';
import type { KeySealer } from './sealer.ts';

export const DEFAULT_PORT = 8787;
export const HISTORY_LIMIT = 200;
const JOIN_VERSION = 1;
export const LOOPBACK = '127.0.0.1';

function bind(server: Server, address: string, port: number): Promise<Server> {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, address, () => {
      server.off('error', fail);
      done(server);
    });
  });
}

export interface HostOptions {
  readonly storage: Storage
  readonly clock: Clock
  readonly random: Random
  /** The packs the program brings; those the DM added are read from the storage. */
  readonly packs: readonly PackFile[]
  /** What sealed the campaign's keys when it was created. */
  readonly sealer: KeySealer
  /** Version of this program, recorded in snapshots. */
  readonly code: string
  readonly appDir: string | null
  readonly port?: number
  /**
   * The one address to listen on: the one in the QR, so other networks the machine is on reach nothing.
   * The loopback address by default.
   */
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
  /** The campaign's keys, opened for as long as the table runs. */
  readonly keys: CampaignKeys;
  readonly table: Table;
  readonly gateway: Gateway;
  #server: Server;
  #address: string;
  readonly #port: number;
  readonly #listener: () => Server;
  /** Servers replaced by another address, kept until the host stops so their connections can be closed. */
  readonly #retired = new Set<Server>();
  readonly #local = new MemoryTransport();
  readonly #secret: string;
  /** The hash of each pack, by id, as `createCampaign` pins them. */
  readonly packs: Readonly<Record<string, string>>;
  /** Every pack loaded: the program's and the added ones. */
  readonly files: readonly PackFile[];
  /** Added packs that could not be loaded. */
  readonly unreadable: readonly string[];
  /** What of the loaded packs does not count. */
  readonly skipped: readonly Skipped[];
  readonly #builtIn: ReadonlySet<string>;
  readonly #storage: Storage;
  readonly #history: () => Promise<HistoryEntry[]>;
  readonly #keepSecret: () => Promise<void>;

  private constructor(
    record: CampaignRecord,
    keys: CampaignKeys,
    table: Table,
    gateway: Gateway,
    listening: { readonly server: Server, readonly address: string, readonly listener: () => Server },
    secret: string,
    packs: Readonly<Record<string, string>>,
    readHistory: () => Promise<HistoryEntry[]>,
    keep: () => Promise<void>,
    content: { readonly files: readonly PackFile[], readonly unreadable: readonly string[], readonly skipped: readonly Skipped[], readonly builtIn: ReadonlySet<string>, readonly storage: Storage },
  ) {
    this.files = content.files;
    this.unreadable = content.unreadable;
    this.skipped = content.skipped;
    this.#builtIn = content.builtIn;
    this.#storage = content.storage;
    this.record = record;
    this.keys = keys;
    this.#server = listening.server;
    this.#address = listening.address;
    this.#port = (listening.server.address() as AddressInfo).port;
    this.#listener = listening.listener;
    this.packs = packs;
    this.#history = readHistory;
    this.#keepSecret = keep;
    this.table = table;
    this.gateway = gateway;
    this.#secret = secret;
  }

  static async open(options: HostOptions): Promise<Host> {
    const { storage, clock, random, packs: programPacks } = options;
    const record = await readCampaign(storage);
    if (!record) throw new Error('no campaign in this storage');
    const keys = await openKeys(record, options.sealer);
    const trust = record.rotations.reduce(addRotation, openTrust(record.genesis, record.id));
    const added = await addedPacks(storage, programPacks);
    const files = [...programPacks, ...added.files];
    const packs = srdEngine.loadPacks(files.map((f) => f.json));
    const packFiles = files.map((f) => {
      const bytes = packBytes(parseAnyPack(f.json));
      return { id: f.id, hash: packHashOfBytes(bytes), bytes };
    });
    const packHashes = Object.fromEntries(packFiles.map((f) => [f.id, f.hash]));
    const bytesByHash = new Map(packFiles.map((f) => [f.hash, f.bytes]));
    const playerPacks = new Set(files.filter((f) => f.visibility === 'players').map((f) => f.id));
    const handlers = createHandlers(srdEngine, packs, playerPacks);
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
      packs: packHashes,
      processor,
      render: NO_RENDER,
      takeOver: { dm: toBase64Url(keys.dm.publicKey), roomSecret: record.roomSecret },
    });
    const secret = await openingSecret({ storage, clock, random, sealer: options.sealer });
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
      categoryOf: (type) => handlers[type]?.category,
      // The storage too: a pack just added is pinned by the state before the table reopens with it.
      packBytes: async (hash) => bytesByHash.get(hash) ?? (await storage.getPack(hash)),
    });
    const listener = (): Server => createHttpServer({ appDir: options.appDir, onConnection: (connection) => void gateway.accept(connection) });
    const address = options.listen ?? LOOPBACK;
    const server = await bind(listener(), address, options.port ?? DEFAULT_PORT);
    // The DM's history: the last entries of the whole log.
    const readHistory = async (): Promise<HistoryEntry[]> => {
      const facts = await storage.readFacts(null);
      const viewer = { person: '', isDm: true, session: 'open' as const };
      return historyOf(table.state, facts, viewer, { categoryOf: (type) => handlers[type]?.category }).slice(-HISTORY_LIMIT);
    };
    const host = new Host(record, keys, table, gateway, { server, address, listener }, secret, packHashes, readHistory, () => keepSecret(secret, { storage, clock, sealer: options.sealer }), {
      files,
      unreadable: added.unreadable,
      skipped: packs.skipped,
      builtIn: new Set(programPacks.map((f) => f.id)),
      storage,
    });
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

  /** Validates a pack file the DM picked; changes nothing. */
  checkPack(path: string): Promise<CheckedPack> {
    return checkPackFile(path, this.files, this.#builtIn);
  }

  /**
   * Keeps a checked pack and returns the arguments of `setPacks`. The table serves and validates with it once opened
   * again.
   */
  async keepPack(checked: CheckedPack): Promise<{ readonly packs: Readonly<Record<string, string>> }> {
    await keepPack(this.#storage, checked);
    return { packs: { ...this.packs, [checked.file.id]: checked.hash } };
  }

  /** The arguments of `setPacks` without an added pack. Throws AddPackError when it cannot go. */
  withoutPack(id: string): { readonly packs: Readonly<Record<string, string>> } {
    if (this.#builtIn.has(id)) throw new AddPackError('builtIn', id);
    checkRemoval(id, this.files);
    const { [id]: _removed, ...packs } = this.packs;
    return { packs };
  }

  /** Stops loading it, once `setPacks` recorded that. */
  dropPack(id: string): Promise<void> {
    return dropPack(this.#storage, id);
  }

  get port(): number {
    return this.#port;
  }

  /** The address the table listens on. */
  get address(): string {
    return this.#address;
  }

  /**
   * Listens on `address` instead, on the same port, so the QR changes only its host. Connections already open stay;
   * the previous address accepts no new one.
   */
  async listenOn(address: string): Promise<void> {
    if (address === this.#address) return;
    const next = await bind(this.#listener(), address, this.#port);
    const previous = this.#server;
    this.#server = next;
    this.#address = address;
    this.#retired.add(previous);
    previous.close(() => this.#retired.delete(previous));
  }

  /** What happened at the table, oldest first. */
  history(): Promise<HistoryEntry[]> {
    return this.#history();
  }

  /** The monsters taken out of the order of the fight that is on, from the whole log. */
  async removedMonsters(): Promise<RemovedMonster[]> {
    const fight = this.table.state.combat;
    return fight === null ? [] : removedMonsters(await this.#storage.readFacts(null), fight.id);
  }

  /** A connection to the table inside this process, for the program's own window: no network in between. */
  connectLocal(): Promise<Connection> {
    return this.#local.connect();
  }

  joinPayload(): JoinPayload {
    return { v: JOIN_VERSION, table: toBase64Url(this.keys.table.publicKey), secret: this.#secret, campaign: { id: this.record.id, name: this.record.name } };
  }

  /** The URLs to show as QR, for the address listened on first and then the others the DM may choose. */
  joinUrls(addresses: readonly string[] = [this.#address, ...lanAddresses().filter((a) => a !== this.#address)]): string[] {
    const fragment = toBase64Url(canonicalBytes(this.joinPayload()));
    return addresses.map((address) => `http://${address}:${this.port}/#j=${fragment}`);
  }

  /** Stops the table once what it is doing is stored. The storage must still be open. `closed`: its phones will not find it again. */
  async stop(reason: 'paused' | 'closed' = 'paused'): Promise<void> {
    await this.gateway.pause(reason);
    await this.table.read(() => null);
    // Without it the next opening makes a new secret, and the phones scan the QR again.
    if (!this.table.closed) await this.#keepSecret().catch(() => {});
    await this.#local.close();
    await Promise.all([this.#server, ...this.#retired].map(async (server) => {
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await closed;
    }));
  }
}
