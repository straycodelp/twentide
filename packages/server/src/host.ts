// One campaign's table in this process: storage, table and gateway. How devices reach it is the caller's.
import { packBytes, packHashOfBytes, parseAnyPack, type Skipped } from '@twentide/core/packs';
import {
  addRotation,
  canonicalBytes,
  createHandlers,
  createRulesCheck,
  createSheetDeriver,
  DECIDE_TYPES,
  srdEngine,
  history as historyOf,
  matrixPermission,
  MemoryTransport,
  openTrust,
  processCommand,
  removedMonsters,
  toBase64Url,
  type CampaignState,
  type Clock,
  type Connection,
  type HistoryEntry,
  type Json,
  type PersonId,
  type RemovedMonster,
  type Random,
  type Storage,
  type DropCode,
} from '@twentide/core';
import { Gateway, Table, type Processor, type Renderer } from '@twentide/table';
import type { MemberDevice } from './bridge.ts';
import { genesisHashOf, openKeys, readCampaign, type CampaignKeys, type CampaignRecord } from './campaign.ts';
import { memberDevices, revokedByDm } from './devices.ts';
import { addedPacks, AddPackError, checkPackFile, checkRemoval, dropPack, keepPack, type CheckedPack, type PackFile } from './packs.ts';
import { lastingSecret, newSecret, openingSecret, secretEntry } from './join-secret.ts';
import type { KeySealer } from './sealer.ts';
import { NO_TERMS, refusedBy, type Terms } from './terms.ts';

export const HISTORY_LIMIT = 200;
const JOIN_VERSION = 1;
/** A command of a type this program does not know: what it says is not repeated. */
const UNKNOWN_COMMAND = 'unknown';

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
  /** The invitation lasts until it is replaced, by the DM or because a member is removed; otherwise it is the table's, for as long as it is open. */
  readonly lastingInvitation?: boolean
  /** The invitation was replaced. */
  readonly invitationChanged?: () => void
  /** Told who the players are at every opening, and each time one comes or goes; before a device of a new one is let in. */
  readonly players?: (players: readonly PersonId[]) => void
  /** What the campaign may do, asked at each command. */
  readonly terms?: () => Terms
  /** Told the type of each command they do not allow; `unknown` for one this program does not know. */
  readonly refused?: (command: string, code: DropCode) => void
}

/** Stores the entries, by key. */
export type Store = (entries: Readonly<Record<string, Json>>) => Promise<void>;

/** The invitation as the table keeps it. */
interface Invitations {
  readonly secret: string
  readonly lasting: boolean
  readonly make: () => Promise<string>
  readonly entry: (secret: string) => Promise<Readonly<Record<string, Json>>>
  readonly store: Store
  readonly changed: () => void
}

/** The QR's payload. */
export interface JoinPayload {
  readonly v: number
  readonly table: string
  readonly secret: string
  readonly campaign: { readonly id: string, readonly name: string }
}

/** The link a QR holds: the invitation in the fragment, which no server is sent. */
export const joinUrl = (page: string, payload: JoinPayload): string => `${page}#j=${toBase64Url(canonicalBytes(payload))}`;

const playersOf = ({ members }: CampaignState): PersonId[] => Object.entries(members).flatMap(([id, { role }]) => (role === 'player' ? [id] : []));

// Connections receive views through the gateway, never the table's own rendering.
const NO_RENDER: Renderer = { full: () => canonicalBytes(null), update: () => canonicalBytes(null) };

export class Host {
  readonly record: CampaignRecord;
  /** The campaign's keys, opened for as long as the table runs. */
  readonly keys: CampaignKeys;
  readonly table: Table;
  readonly gateway: Gateway;
  readonly #local = new MemoryTransport();
  readonly #invitations: Invitations;
  #secret: string;
  /** The replacement of the invitation being stored. */
  #renewing: Promise<void> = Promise.resolve();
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

  private constructor(
    record: CampaignRecord,
    keys: CampaignKeys,
    table: Table,
    gateway: Gateway,
    invitations: Invitations,
    packs: Readonly<Record<string, string>>,
    readHistory: () => Promise<HistoryEntry[]>,
    content: { readonly files: readonly PackFile[], readonly unreadable: readonly string[], readonly skipped: readonly Skipped[], readonly builtIn: ReadonlySet<string>, readonly storage: Storage },
  ) {
    this.files = content.files;
    this.unreadable = content.unreadable;
    this.skipped = content.skipped;
    this.#builtIn = content.builtIn;
    this.#storage = content.storage;
    this.record = record;
    this.keys = keys;
    this.packs = packs;
    this.#history = readHistory;
    this.table = table;
    this.gateway = gateway;
    this.#invitations = invitations;
    this.#secret = invitations.secret;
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
    const { terms = () => NO_TERMS } = options;
    const processor: Processor = ({ state, command, dice, history }) => {
      const outcome = processCommand({ state, command, trust, presented: record.presented, handlers, permission: matrixPermission, rules, dice, history });
      const code = refusedBy(terms(), state, command, outcome);
      if (code === null) return outcome;
      options.refused?.(DECIDE_TYPES.has(command.type) || Object.hasOwn(handlers, command.type) ? command.type : UNKNOWN_COMMAND, code);
      return { kind: 'drop', code };
    };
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
    const { sealer, lastingInvitation: lasting = false, invitationChanged = () => {} } = options;
    const secret = await (lasting ? lastingSecret : openingSecret)({ storage, clock, random, sealer });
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
    // The DM's history: the last entries of the whole log.
    const readHistory = async (): Promise<HistoryEntry[]> => {
      const facts = await storage.readFacts(null);
      const viewer = { person: '', isDm: true, session: 'open' as const };
      return historyOf(table.state, facts, viewer, { categoryOf: (type) => handlers[type]?.category }).slice(-HISTORY_LIMIT);
    };
    const invitations: Invitations = {
      secret,
      lasting,
      make: () => newSecret(random),
      entry: (made) => secretEntry(made, { clock, sealer }),
      store: async (entries) => {
        for (const [key, value] of Object.entries(entries)) await storage.put(key, value);
      },
      changed: invitationChanged,
    };
    const host = new Host(record, keys, table, gateway, invitations, packHashes, readHistory, {
      files,
      unreadable: added.unreadable,
      skipped: packs.skipped,
      builtIn: new Set(programPacks.map((f) => f.id)),
      storage,
    });
    if (lasting) {
      // Who was removed still has the link.
      await table.watch((fact) => {
        if (fact.command?.type === 'removeMember' && fact.status === 'accepted') host.newInvitation().catch((error: unknown) => console.error('the invitation was not replaced:', error));
      });
    }
    const { players } = options;
    if (players) {
      let { members } = table.state;
      await table.watch((_fact, state) => {
        if (state.members === members) return;
        members = state.members;
        players(playersOf(state));
      }, (state) => {
        members = state.members;
        players(playersOf(state));
      });
    }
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
  checkPack(path: string, check = checkPackFile): Promise<CheckedPack> {
    return check(path, this.files, this.#builtIn);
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

  /** What happened at the table, oldest first. */
  history(): Promise<HistoryEntry[]> {
    return this.#history();
  }

  /** The players' devices that may enter. */
  async devices(): Promise<MemberDevice[]> {
    const facts = await this.#storage.readFacts(null);
    return memberDevices(this.table.state, facts, (id) => this.gateway.isConnected(id));
  }

  /** Whether the DM revoked a device of `person`. */
  async distrusts(person: PersonId): Promise<boolean> {
    return revokedByDm(this.table.state, await this.#storage.readFacts(null), person);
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

  /**
   * Replaces the invitation: the links given until now admit nobody new. `store` may write more in the same
   * transaction.
   */
  newInvitation(store: Store = this.#invitations.store): Promise<void> {
    const { lasting, make, entry, changed } = this.#invitations;
    const renewed = this.#renewing.then(async () => {
      const secret = await make();
      if (lasting) await store(await entry(secret));
      this.#secret = secret;
      this.gateway.renewSecret(secret);
      changed();
    });
    this.#renewing = renewed.catch(() => {});
    return renewed;
  }

  joinPayload(): JoinPayload {
    return { v: JOIN_VERSION, table: toBase64Url(this.keys.table.publicKey), secret: this.#secret, campaign: { id: this.record.id, name: this.record.name } };
  }

  /** Stops the table once what it is doing is stored. The storage must still be open. `closed`: its phones will not find it again. */
  async stop(reason: 'paused' | 'closed' = 'paused'): Promise<void> {
    await this.gateway.pause(reason);
    await this.table.read(() => null);
    await this.#renewing;
    // Without it the next opening makes a new secret, and the phones scan the QR again.
    const { lasting, entry, store } = this.#invitations;
    if (!lasting && !this.table.closed) await entry(this.#secret).then(store).catch(() => {});
    await this.#local.close();
  }
}
