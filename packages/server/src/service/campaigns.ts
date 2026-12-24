// The open campaigns: each in its process, opened for whoever connects and closed when nobody has for a while.
import type { NewCampaign } from './messages.ts';
import type { WorkerProcess } from './worker-process.ts';

export interface CampaignLimits {
  /** Campaigns open at once, those opening and closing included. */
  readonly open: number
  /** Of these, those made by one account: the others keep room for theirs. */
  readonly openPerAccount: number
  /** Campaigns that may be opening at once: each keeps a processor busy for seconds. */
  readonly opening: number
  /** How long a campaign stays open with nobody connected. */
  readonly idleMs: number
  /** How long one that does not open is kept once its DM left: they may come back to what they were repairing. */
  readonly brokenMs: number
}

/** The longest a campaign that keeps failing is left alone before it is tried again. */
export const MAX_RETRY_MS = 60_000;
/** A process that lived this long did not fail at opening: the count of failures starts again. */
const STEADY_MS = 60_000;

/** `failing`: it did not open, or its process ended, a moment ago. `full`: no room for one more. `tooManyOpen`: the others of its account hold all
 * the places it has. */
export type Refusal = 'failing' | 'full' | 'tooManyOpen' | 'stopping';

export class CampaignRefused extends Error {
  override readonly name = 'CampaignRefused';
  readonly refusal: Refusal;

  constructor(refusal: Refusal, options?: ErrorOptions) {
    super(`the campaign cannot be reached: ${refusal}`, options);
    this.refusal = refusal;
  }
}

/** A campaign kept open until `release`. */
export interface Hold {
  readonly socket: string
  /** Null when the campaign did not open. */
  readonly invitation: string | null
  release(): void
}

/** `maker`: the account a campaign being made is for, which is not recorded yet. */
interface HoldOptions {
  readonly create?: NewCampaign | null
  readonly asDm?: boolean
  readonly maker?: string | null
}

interface Entry {
  /** The account it counts for; null for none. */
  readonly maker: string | null
  worker: WorkerProcess | null
  ready: Promise<void>
  uses: number
  /** Its DM has been here. */
  dm: boolean
  idle: { readonly since: number, readonly timer: ReturnType<typeof setTimeout> } | null
  closing: Promise<void> | null
}

interface Failures {
  readonly count: number
  readonly until: number
}

function use(entry: Entry): Entry {
  entry.uses++;
  if (entry.idle) clearTimeout(entry.idle.timer);
  entry.idle = null;
  return entry;
}

function longestIdle(entries: readonly Entry[]): Entry | undefined {
  return entries
    .filter((e) => e.closing !== null || e.idle !== null)
    .toSorted((a, b) => (a.closing ? 0 : (a.idle?.since ?? 0)) - (b.closing ? 0 : (b.idle?.since ?? 0)))[0];
}

export class Campaigns {
  readonly #start: (slug: string, create: NewCampaign | null) => WorkerProcess;
  readonly #limits: CampaignLimits;
  readonly #makerOf: (slug: string) => string | null;
  readonly #entries = new Map<string, Entry>();
  readonly #failures = new Map<string, Failures>();
  #opening = 0;
  readonly #waiting: (() => void)[] = [];
  #stopping = false;

  constructor(start: (slug: string, create: NewCampaign | null) => WorkerProcess, limits: CampaignLimits, makerOf: (slug: string) => string | null) {
    this.#start = start;
    this.#limits = limits;
    this.#makerOf = makerOf;
  }

  /** The processes running, by campaign. */
  get running(): ReadonlyMap<string, number | undefined> {
    return new Map([...this.#entries].map(([slug, entry]) => [slug, entry.worker?.pid]));
  }

  /**
   * Opens the campaign unless it is open, and keeps it so until released. Throws CampaignRefused. Its DM (`asDm`) is
   * also given one that does not open, to repair it, and does not wait for it to be tried again.
   */
  async hold(slug: string, { create = null, asDm = false, maker = this.#makerOf(slug) }: HoldOptions = {}): Promise<Hold> {
    // Players do not keep one that does not open: each try would put off its end.
    if (!asDm && this.#entries.get(slug)?.idle && this.#entries.get(slug)?.worker?.invitation === null) throw new CampaignRefused('failing');
    const entry = await this.#take(slug, create, asDm, maker);
    if (asDm) entry.dm = true;
    let held = true;
    const release = (): void => {
      if (!held) return;
      held = false;
      entry.uses--;
      if (entry.uses === 0) this.#rest(slug, entry);
    };
    try {
      await entry.ready;
      const { socket = '', invitation = null } = entry.worker ?? {};
      if (invitation === null && !asDm) throw new CampaignRefused('failing');
      return { socket, invitation, release };
    } catch (error) {
      release();
      throw error instanceof CampaignRefused ? error : new CampaignRefused('failing', { cause: error });
    }
  }

  /** Closes the campaign, if it is open or did not manage to open; resolves once its process is gone. */
  async close(slug: string): Promise<void> {
    const entry = this.#entries.get(slug);
    if (entry) await this.#close(entry);
  }

  /** Closes every campaign, each once what it is doing is stored. */
  async stop(): Promise<void> {
    this.#stopping = true;
    await Promise.all([...this.#entries.values()].map((entry) => this.#close(entry)));
  }

  /** The open campaign, or a new one, counted as in use at once: nothing can close it in between. */
  async #take(slug: string, create: NewCampaign | null, asDm: boolean, maker: string | null): Promise<Entry> {
    for (;;) {
      if (this.#stopping) throw new CampaignRefused('stopping');
      const found = this.#entries.get(slug);
      if (found && !found.closing) return use(found);
      if (found?.closing) {
        await found.closing;
        continue;
      }
      if (!asDm && (this.#failures.get(slug)?.until ?? 0) > Date.now()) throw new CampaignRefused('failing');
      const open = [...this.#entries.values()];
      const own = this.#ownOf(maker);
      const ownFull = own.length >= this.#limits.openPerAccount;
      if (!ownFull && open.length < this.#limits.open) return use(this.#add(slug, create, maker));
      const idle = longestIdle(ownFull ? own : open);
      if (!idle) throw new CampaignRefused(ownFull ? 'tooManyOpen' : 'full');
      await this.#close(idle);
    }
  }

  /** Whether it is closed, and would not open now since the others of its account are in use. */
  isCrowdedOut(slug: string): boolean {
    const own = this.#ownOf(this.#makerOf(slug));
    return !this.#entries.has(slug) && own.length >= this.#limits.openPerAccount && !longestIdle(own);
  }

  #ownOf(maker: string | null): Entry[] {
    return maker === null ? [] : [...this.#entries.values()].filter((e) => e.maker === maker);
  }

  #add(slug: string, create: NewCampaign | null, maker: string | null): Entry {
    const entry: Entry = { maker, worker: null, ready: Promise.resolve(), uses: 0, dm: false, idle: null, closing: null };
    entry.ready = this.#open(slug, entry, create);
    entry.ready.catch(() => {});
    this.#entries.set(slug, entry);
    return entry;
  }

  async #open(slug: string, entry: Entry, create: NewCampaign | null): Promise<void> {
    await this.#turn();
    try {
      if (entry.closing || this.#stopping) {
        this.#entries.delete(slug);
        throw new CampaignRefused('stopping');
      }
      const started = Date.now();
      const worker = this.#run(slug, create, started);
      entry.worker = worker;
      void worker.gone.then((asked) => {
        this.#entries.delete(slug);
        if (entry.idle) clearTimeout(entry.idle.timer);
        if (asked && worker.invitation !== null) this.#failures.delete(slug);
        else this.#failed(slug, started);
      });
      await worker.ready;
    } finally {
      this.#opening--;
      this.#waiting.shift()?.();
    }
  }

  /** Starts the process; one the system does not start is forgotten, to be tried again later. */
  #run(slug: string, create: NewCampaign | null, started: number): WorkerProcess {
    try {
      return this.#start(slug, create);
    } catch (error) {
      this.#entries.delete(slug);
      this.#failed(slug, started);
      throw error;
    }
  }

  /** Waits until fewer than the limit are opening. */
  async #turn(): Promise<void> {
    while (this.#opening >= this.#limits.opening) await new Promise<void>((done) => this.#waiting.push(done));
    this.#opening++;
  }

  #failed(slug: string, started: number): void {
    const now = Date.now();
    const count = now - started >= STEADY_MS ? 1 : (this.#failures.get(slug)?.count ?? 0) + 1;
    this.#failures.set(slug, { count, until: now + Math.min(MAX_RETRY_MS, 1000 * 2 ** (count - 1)) });
  }

  #rest(slug: string, entry: Entry): void {
    if (entry.closing || this.#entries.get(slug) !== entry) return;
    const broken = entry.worker?.invitation === null;
    // One that did not open is of use to its DM alone: whoever comes next has it tried again.
    if (broken && !entry.dm) return void this.#close(entry);
    entry.idle = { since: Date.now(), timer: setTimeout(() => void this.#close(entry), broken ? this.#limits.brokenMs : this.#limits.idleMs) };
  }

  #close(entry: Entry): Promise<void> {
    if (entry.idle) clearTimeout(entry.idle.timer);
    entry.idle = null;
    // One still waiting for its turn to open sees `closing` and gives up.
    entry.closing ??= entry.worker ? entry.worker.stop() : entry.ready.then(() => {}, () => {});
    return entry.closing;
  }
}
