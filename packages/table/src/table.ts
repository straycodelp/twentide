// The table's skeleton: every input goes through one serial queue, becomes a signed fact, is stored durably and
// only then applied and sent. What resolves a
// command, what a client is sent and the lease are supplied from outside or
// come later.
import {
  applyFact,
  createDice,
  emptyState,
  hashFact,
  newEpochId,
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
  type Connection,
  type Dice,
  type Fact,
  type LogPoint,
  type Random,
  type Replayed,
  type SigningKeyPair,
  type Storage,
  type SystemEvent,
  type UnsignedFact,
} from '@twentide/core';
import { TableError } from './errors.ts';
import { SendQueue } from './send-queue.ts';
import { SerialQueue } from './serial-queue.ts';

export const WRITE_TIMEOUT_MS = 10_000;
export const SEND_QUEUE_LIMIT = 256;

/** What a command turns into: the parts of a fact that depend on the command. */
export type Resolution = Pick<Fact, 'status' | 'effects' | 'reasons' | 'exceptions' | 'resolves' | 'rolls' | 'amended'>;

/** A pure function: the same state, command and dice give the same resolution. */
export type Resolver = (state: CampaignState, command: Command, dice: Dice) => Resolution;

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
  readonly resolve: Resolver
  readonly render: Renderer
  readonly sendLimit?: number
  readonly writeTimeoutMs?: number
}

interface Recovered extends Replayed {
  readonly last: Fact | null
  /** Facts applied since the snapshot. */
  readonly since: number
}

async function recover({ ports, campaign, code }: TableOptions): Promise<Recovered> {
  const snapshot = await ports.storage.readSnapshot();
  // A snapshot made by other code is ignored; the log is replayed.
  const usable = snapshot?.code === code ? snapshot : null;
  const facts = await ports.storage.readFacts(usable?.at ?? null);
  const from = usable ? { state: usable.state, at: usable.at } : { state: emptyState(campaign), at: null };
  return { ...replay(from, facts), last: await ports.storage.lastFact(), since: facts.length };
}

/** Whether `fact` belongs to an epoch this table may continue: still open, and signed by its key. */
function resumes(fact: Fact, secretKey: Uint8Array): boolean {
  // Ed25519 signatures are deterministic: signing the same fact again gives the same one only with the same key.
  return fact.system?.type !== 'epochEnd' && signFact(fact, secretKey).sig === fact.sig;
}

export class Table {
  readonly #options: TableOptions;
  readonly #queue = new SerialQueue();
  readonly #connections = new Set<SendQueue>();
  #state: CampaignState;
  #last: Fact | null;
  #since: number;
  #epoch = '';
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
    if (last && resumes(last, options.key.secretKey)) table.#epoch = last.epoch;
    else await table.#queue.run(() => table.#startEpoch());
    return table;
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

  submit(command: Command): Promise<Fact> {
    return this.#queue.run(async () => {
      this.#checkOpen();
      const seed = await this.#options.ports.random.bytes(DICE_SEED_LENGTH);
      const resolution = this.#options.resolve(this.#state, command, createDice(seed));
      return this.#record({ kind: 'command', command, ...resolution });
    });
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
      await this.#record(this.#systemFact({ type: 'epochEnd', state: stateHash(this.#state) }));
      this.#closed = true;
      for (const queue of this.#connections) queue.finish();
    });
  }

  #checkOpen(): void {
    if (this.#stopped) throw new TableError('stopped', 'the table stopped: open it again from its log');
    if (this.#closed) throw new TableError('closed', 'the session is closed');
  }

  #systemFact(system: SystemEvent) {
    return { kind: 'system' as const, system, status: 'accepted' as const, effects: [] };
  }

  async #startEpoch(): Promise<void> {
    const last = this.#last;
    const parent = last ? { epoch: last.epoch, seq: last.seq, hash: hashFact(last) } : null;
    this.#epoch = newEpochId(await this.#options.ports.random.bytes(ID_BYTES));
    const table = toBase64Url(this.#options.key.publicKey);
    await this.#record(this.#systemFact({ type: 'epochStart', table, parent }));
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
    const due = snapshotDue(fact, this.#since + 1);
    const snapshot = due ? takeSnapshot({ epoch: fact.epoch, seq: fact.seq }, next, this.#options.code) : undefined;
    await this.#write(fact, snapshot);
    this.#state = next;
    this.#last = fact;
    this.#since = due ? 0 : this.#since + 1;
    if (this.#connections.size > 0) {
      const message = this.#options.render.update(next, fact);
      for (const queue of this.#connections) queue.push(message);
    }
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
