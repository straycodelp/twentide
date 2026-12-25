// The table: inputs run through one serial queue; each becomes a signed fact, stored durably before it is applied
// and sent.
import {
  applyFact,
  createDice,
  epochStartEvent,
  epochStartOf,
  leaseMismatch,
  ownLease,
  PROTOCOL_RANGE,
  convertFact,
  isUndoOf,
  logStart,
  undoTarget,
  migrateState,
  hashFact,
  keyId,
  newEpochId,
  relatedKeys,
  replay,
  signFact,
  snapshotDue,
  STATE_SCHEMA_VERSION,
  stateHash,
  takeSnapshot,
  toBase64Url,
  DICE_SEED_LENGTH,
  ID_BYTES,
  type CampaignId,
  type CampaignState,
  type Clock,
  type Command,
  type CommandKey,
  type Effect,
  type EpochStart,
  type Connection,
  type Fact,
  type Lease,
  type Log,
  type LogPoint,
  type Outcome,
  type PipelineInput,
  type Random,
  type Replayed,
  type SigningKeyPair,
  type Storage,
  type SystemEvent,
  type UnsignedFact,
} from '@twentide/core';
import { TableError } from './errors.ts';
import { RateLimiter } from './rate-limit.ts';
import { SendQueue } from './send-queue.ts';
import { SerialQueue } from './serial-queue.ts';
import { takeOverEffects, type TakeOver } from './take-over.ts';

export const WRITE_TIMEOUT_MS = 10_000;
export const SEND_QUEUE_LIMIT = 256;

/** What the table gives the pipeline for one command; the rest of `PipelineInput` is the processor's own. */
export type ProcessInput = Pick<PipelineInput, 'state' | 'command' | 'dice' | 'history'>;

/** A pure function: the same input gives the same outcome. Usually `processCommand` with the campaign's trust. */
export type Processor = (input: ProcessInput) => Outcome;

/** What became of a submitted command. A drop is never logged: its author is sent `error { code }`. */
export type Submitted =
  | { readonly kind: 'recorded', readonly fact: Fact }
  | { readonly kind: 'duplicate', readonly fact: Fact }
  | { readonly kind: 'drop', readonly code: Extract<Outcome, { kind: 'drop' }>['code'] };

/** Called inside the serial queue after each recorded fact; must not throw or wait. */
export type FactListener = (fact: Fact, state: CampaignState) => void;

/** What a connection is sent: the whole view when it attaches, then one message per fact. */
export interface Renderer {
  full(state: CampaignState, at: LogPoint | null): Uint8Array
  update(state: CampaignState, fact: Fact): Uint8Array
}

export interface TableOptions {
  readonly ports: { readonly storage: Storage, readonly clock: Clock, readonly random: Random }
  readonly campaign: CampaignId
  /** `prev` of the campaign's first epoch. */
  readonly genesisHash: string
  readonly key: SigningKeyPair
  /** Version of this code, recorded in snapshots. */
  readonly code: string
  /** Rules engine version, recorded in `epochStart`. */
  readonly engine: string
  /** Hash of each pack this program loads, by pack id: pinned by `epochStart`. */
  readonly packs: Readonly<Record<string, string>>
  readonly protocol?: readonly [number, number]
  /** A lease for the next epoch issued elsewhere (a restore); otherwise the table signs its own. */
  readonly lease?: Lease
  /** What the state gets when the log was last written by another table: absent, that table's devices stay admitted. */
  readonly takeOver?: TakeOver
  readonly processor: Processor
  readonly render: Renderer
  readonly sendLimit?: number
  readonly writeTimeoutMs?: number
}

interface Recovered extends Replayed {
  readonly last: Fact | null
  readonly since: Since
}

/** The facts applied since the last snapshot. */
interface Since {
  readonly count: number
  /** How long they are as JSON. */
  readonly length: number
}

const NONE: Since = { count: 0, length: 0 };
const withOne = ({ count, length }: Since, fact: Fact): Since => ({ count: count + 1, length: length + JSON.stringify(fact).length });

async function recover({ ports, campaign }: TableOptions): Promise<Recovered> {
  const snapshot = await ports.storage.readSnapshot();
  // Replay runs no handler and no engine, so a snapshot depends on its format alone; one that names none is ignored.
  const usable = typeof snapshot?.sv === 'number' && snapshot.sv <= STATE_SCHEMA_VERSION ? snapshot : null;
  let end: Replayed = usable ?? logStart(campaign);
  let since = NONE;
  for await (const fact of ports.storage.facts(usable?.at ?? null)) {
    end = replay(end, [fact]);
    since = withOne(since, fact);
  }
  // The next fact is written in today's format, so the state is converted now.
  return { at: end.at, state: migrateState(end.state, end.sv), sv: STATE_SCHEMA_VERSION, last: await ports.storage.lastFact(), since };
}

/** Ed25519 signatures are deterministic: signing the same fact again gives the same one only with the same key. */
const signedWith = (fact: Fact, secretKey: Uint8Array): boolean => signFact(fact, secretKey).sig === fact.sig;

/** Whether `fact` belongs to an epoch this table may continue: still open, and signed by its key. */
const resumes = (fact: Fact, secretKey: Uint8Array): boolean => fact.system?.type !== 'epochEnd' && signedWith(fact, secretKey);

const samePacks = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, hash]) => Object.hasOwn(b, id) && b[id] === hash);

/** Whether an epoch begun with `start` validates commands as this program does: the same engine and packs. */
const sameTerms = (start: EpochStart, { engine, packs }: TableOptions): boolean => start.engine === engine && samePacks(start.packs, packs);

const pointKey = (fact: Fact): string => `${fact.epoch}:${fact.seq}`;

const isOld = (f: Fact): boolean => f.sv !== STATE_SCHEMA_VERSION && f.status === 'accepted' && f.effects.length > 0;

export class Table {
  readonly #options: TableOptions;
  readonly #queue = new SerialQueue();
  readonly #connections = new Set<SendQueue>();
  readonly #limiter = new RateLimiter();
  readonly #listeners = new Set<FactListener>();
  readonly #convertedFacts = new Map<string, Fact>();
  #state: CampaignState;
  #last: Fact | null;
  #since: Since;
  #epoch = '';
  #lease: Lease | null = null;
  #closed = false;
  #stopped = false;

  private constructor(options: TableOptions, recovered: Recovered) {
    this.#options = options;
    this.#state = recovered.state;
    this.#last = recovered.last;
    this.#since = recovered.since;
  }

  /** Recovers from storage, then continues the open epoch or starts a new one. */
  static async open(options: TableOptions): Promise<Table> {
    const table = new Table(options, await recover(options));
    const last = table.#last;
    if (last && !options.lease && resumes(last, options.key.secretKey)) {
      const fact = await options.ports.storage.epochStart(last.epoch);
      const start = fact ? epochStartOf(fact) : null;
      if (!start) throw new TableError('storage', `epoch ${last.epoch} has no epochStart`);
      table.#epoch = last.epoch;
      table.#lease = start.lease;
      if (sameTerms(start, options)) return table;
      // An update changed the engine or a pack since the epoch began: it ends, and the next one pins what is loaded.
      await table.#queue.run(async () => {
        await table.#writeEpochEnd();
        await table.#startEpoch();
      });
    } else await table.#queue.run(() => table.#startEpoch());
    return table;
  }

  /** The lease of the current epoch, shown to clients at a join. */
  get lease(): Lease {
    if (!this.#lease) throw new TableError('closed', 'no epoch is open');
    return this.#lease;
  }

  get state(): CampaignState {
    return this.#state;
  }

  get at(): LogPoint | null {
    return this.#last ? { epoch: this.#last.epoch, seq: this.#last.seq } : null;
  }

  get stopped(): boolean {
    return this.#stopped;
  }

  /** Runs `command` through the pipeline and records it, or answers it from the log, or drops it. */
  submit(command: Command): Promise<Submitted> {
    return this.#queue.run(async () => {
      this.#checkOpen();
      const { random, clock } = this.#options.ports;
      const history = await this.#history(command);
      const dice = createDice(await random.bytes(DICE_SEED_LENGTH));
      const outcome = this.#options.processor({ state: this.#state, command, dice, history });
      if (outcome.kind !== 'record') return outcome;
      if (!this.#limiter.allow(keyId(command.id.dev) ?? command.id.dev, await clock.now())) return { kind: 'drop', code: 'rateLimited' };
      const fact = await this.#record({ kind: 'command', command, ...outcome.resolution });
      if (command.type === 'closeTable' && fact.status === 'accepted') await this.#end();
      return { kind: 'recorded', fact };
    });
  }

  /** Reads ahead the facts the pipeline may ask for, in today's format where it inverts them: it stays synchronous and pure. */
  async #history(command: Command): Promise<PipelineInput['history']> {
    const keys = relatedKeys(command, this.#state);
    const undone = undoTarget(command, this.#state);
    const found = new Map<CommandKey, readonly Fact[]>();
    for (const key of keys) {
      const facts = await this.#options.ports.storage.commandFacts(key);
      found.set(key, key === undone ? await this.#converted(facts, key) : facts);
    }
    return (key) => {
      const known = found.get(key);
      if (!known) throw new Error(`the history of ${key} was not read ahead`);
      return known;
    };
  }

  /** `facts` of the command `key`, with those an undo of it would invert in today's format. Replays the log once for each. */
  async #converted(facts: readonly Fact[], key: CommandKey): Promise<readonly Fact[]> {
    if (!facts.some(isOld) || facts.some((f) => isUndoOf(f, key))) return facts;
    const wanted = new Set(facts.filter((f) => isOld(f) && !this.#convertedFacts.has(pointKey(f))).map(pointKey));
    if (wanted.size > 0) {
      let before: Replayed = logStart(this.#options.campaign);
      for await (const fact of this.log.facts(null)) {
        const point = pointKey(fact);
        if (wanted.delete(point)) this.#convertedFacts.set(point, convertFact(before, fact));
        if (wanted.size === 0) break;
        before = replay(before, [fact]);
      }
    }
    return facts.map((fact) => this.#convertedFacts.get(pointKey(fact)) ?? fact);
  }

  /**
   * Runs `start` inside the serial queue with the current state, then calls `listener` after every fact.
   * Returns the function that stops the calls.
   */
  watch(listener: FactListener, start: (state: CampaignState) => void = () => {}): Promise<() => void> {
    return this.#queue.run(async () => {
      start(this.#state);
      this.#listeners.add(listener);
      return () => this.#listeners.delete(listener);
    });
  }

  /** Runs `task` inside the serial queue with the current state. */
  read<T>(task: (state: CampaignState) => T): Promise<T> {
    return this.#queue.run(async () => task(this.#state));
  }

  /** Runs `task` inside the serial queue with the last facts, oldest first, within `limit`. */
  readRecent(limit: Parameters<Storage['recentFacts']>[0], task: (facts: readonly Fact[]) => void): Promise<void> {
    return this.#queue.run(async () => task(await this.#options.ports.storage.recentFacts(limit)));
  }

  /** What was recorded. Reading the whole of it is long: outside the serial queue, the table goes on in the meantime. */
  get log(): Log {
    return this.#options.ports.storage;
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** Sends `connection` the whole view, then every fact from here on. */
  attach(connection: Connection): Promise<void> {
    return this.#queue.run(async () => {
      this.#checkOpen();
      const queue = new SendQueue(connection, this.#options.sendLimit ?? SEND_QUEUE_LIMIT, (dropped) =>
        this.#connections.delete(dropped),
      );
      this.#connections.add(queue);
      queue.push(this.#options.render.full(this.#state, this.at));
    });
  }

  /** Writes `epochEnd` with the final state hash and closes the connections. */
  close(): Promise<void> {
    return this.#queue.run(async () => {
      this.#checkOpen();
      await this.#end();
    });
  }

  async #end(): Promise<void> {
    await this.#writeEpochEnd();
    this.#closed = true;
    for (const queue of this.#connections) void queue.finish();
  }

  async #writeEpochEnd(): Promise<void> {
    await this.#record(this.#systemFact({ type: 'epochEnd', state: stateHash(this.#state) }));
  }

  #checkOpen(): void {
    if (this.#stopped) throw new TableError('stopped', 'the table stopped: open it again from its log');
    if (this.#closed) throw new TableError('closed', 'the session is closed');
  }

  #systemFact(system: SystemEvent, effects: readonly Effect[] = []) {
    return { kind: 'system' as const, system, status: 'accepted' as const, effects: [...effects] };
  }

  async #startEpoch(): Promise<void> {
    const { campaign, key, engine, protocol, lease: given, ports } = this.#options;
    const last = this.#last;
    const parent = last ? { epoch: last.epoch, seq: last.seq, hash: hashFact(last) } : null;
    const table = toBase64Url(key.publicKey);
    if (given) {
      const why = leaseMismatch(given, campaign, parent, table);
      if (why) throw new TableError('lease', `the lease cannot start this epoch: ${why}`);
    }
    const lease = given ?? ownLease(campaign, newEpochId(await ports.random.bytes(ID_BYTES)), parent, key);
    this.#epoch = lease.body.epoch;
    this.#lease = lease;
    const { packs, takeOver } = this.#options;
    const start = { lease, parent, table, engine, packs, protocol: protocol ?? PROTOCOL_RANGE };
    // A campaign follows the packs of the program that opens it: the epoch that pins new ones records the change.
    const pinned = this.#state.campaign.packs;
    const moved = this.#state.campaign.name !== '' && !samePacks(pinned, packs);
    const taken = takeOver && last && !signedWith(last, key.secretKey);
    const effects: Effect[] = [
      ...(moved ? [{ op: 'set' as const, path: ['campaign', 'packs'], value: packs, prev: pinned }] : []),
      ...(taken ? takeOverEffects(this.#state, takeOver) : []),
    ];
    await this.#record(this.#systemFact(epochStartEvent(start), effects));
  }

  /** Signs the fact, stores it, and only then applies it and sends it. */
  async #record(content: Omit<UnsignedFact, 'epoch' | 'seq' | 'prev' | 'sv' | 'time'>): Promise<Fact> {
    const last = this.#last;
    const fact = signFact(
      {
        epoch: this.#epoch,
        seq: last?.epoch === this.#epoch ? last.seq + 1 : 1,
        prev: last ? hashFact(last) : this.#options.genesisHash,
        sv: STATE_SCHEMA_VERSION,
        time: await this.#options.ports.clock.now(),
        ...content,
      },
      this.#options.key.secretKey,
    );
    // Applying first means a resolution the state cannot take is refused before anything is written.
    const next = applyFact(this.#state, fact);
    const since = withOne(this.#since, fact);
    const due = snapshotDue(fact, since.count, since.length);
    const snapshot = due ? takeSnapshot({ epoch: fact.epoch, seq: fact.seq }, next, this.#options.code) : undefined;
    await this.#write(fact, snapshot);
    this.#state = next;
    this.#last = fact;
    this.#since = due ? NONE : since;
    if (this.#connections.size > 0) {
      const message = this.#options.render.update(next, fact);
      for (const queue of this.#connections) queue.push(message);
    }
    for (const listener of this.#listeners) listener(fact, next);
    return fact;
  }

  async #write(fact: Fact, snapshot: ReturnType<typeof takeSnapshot> | undefined): Promise<void> {
    const { storage, clock } = this.#options.ports;
    const timeout = this.#options.writeTimeoutMs ?? WRITE_TIMEOUT_MS;
    try {
      await Promise.race([
        storage.append(fact, snapshot),
        clock.wait(timeout).then(() => {
          throw new Error(`no answer after ${timeout} ms`);
        }),
      ]);
    } catch (cause) {
      // What was stored is unknown, so nothing more is written from this state.
      this.#stopped = true;
      for (const queue of this.#connections) queue.drop();
      throw new TableError('storage', `fact ${fact.epoch}:${fact.seq} could not be stored`, { cause });
    }
  }
}
