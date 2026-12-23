// The client's side of a table connection: handshake, checks of the table, outbox and confirmed view.
import type { SigningKeyPair } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { canonicalJson, type Json } from '../encoding/json.ts';
import { utf8Decode, utf8Encode } from '../encoding/utf8.ts';
import { commandKey, newNonce, signCommand } from '../log/command.ts';
import type { CampaignId, Command, CommandKey, Key, LogPoint } from '../log/types.ts';
import { IKHandshake } from '../noise/ik.ts';
import { noiseKeyPairFromSeed, noisePublicKey } from '../noise/keys.ts';
import type { Clock, Connection, Random } from '../ports/types.ts';
import { Channel, comparisonCode } from '../protocol/channel.ts';
import { MAX_TABLE_MESSAGE } from '../protocol/frames.ts';
import { keepalive, type Keepalive } from '../protocol/keepalive.ts';
import { commandBytes, commandProblem, MAX_SUBMIT_BYTES, PROTOCOL_VERSION, type Refusal, type TableMessage, type Welcome } from '../protocol/messages.ts';
import { addRotation, checkTable, openTrust, type Trust } from '../trust/trust.ts';
import type { Genesis, Rotation } from '../trust/types.ts';
import { convertView } from '../views/convert.ts';
import { applyViewPatch } from '../views/patch.ts';
import type { CommandResult, HistoryEntry, View } from '../views/types.ts';
import { STATE_SCHEMA_VERSION } from '../state/migrations.ts';
import { outsideView } from '../views/view.ts';
import { OlderHistory } from './history.ts';
import { PackReceiver, type PackStore, type PackTransfer } from './packs.ts';
import { shownView, type Predictor, type Shown } from './shown.ts';

/** How long a command stays in the outbox when no other device confirms it stored. */
export const OUTBOX_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
/** Commands sent per second, under the table's limit of 30. */
export const SUBMIT_PER_SECOND = 25;
/** How long a command the table dropped as `rateLimited` waits before it is sent again. */
export const RATE_LIMITED_RETRY_MS = 2000;
/** How long the client waits for the answers to one batch before it sends the next anyway. */
export const ANSWER_TIMEOUT_MS = 10_000;
/** Without reaching the table this long, the stored view drops what is not shown outside a session. */
export const STALE_VIEW_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 1000;
const ignore = (): void => {};

export interface OutboxEntry {
  readonly command: Command
  readonly created: number
  readonly result?: CommandResult
  /** Set when the table dropped the command without logging it. */
  readonly dropped?: string
}

/** What a client keeps between runs. */
export interface ClientState {
  readonly campaign: CampaignId
  readonly table: Key
  readonly genesis: Genesis | null
  readonly rotations: readonly Rotation[]
  readonly outbox: readonly OutboxEntry[]
  readonly view: View | null
  /** The state format `view` was saved in; 1 when absent. */
  readonly viewFormat?: number
  /** When the table was last heard from, in ms since 1970. */
  readonly heard?: number
}

/** What the caller of `submit` may choose. */
export interface SubmitOptions {
  readonly version?: number
  /** The command's id on this device: submitting the same again gives the command already there. */
  readonly nonce?: string
  /** The point of the log the author saw; the view's when absent. */
  readonly base?: LogPoint
}

export interface ClientOptions {
  readonly key: SigningKeyPair
  readonly random: Random
  readonly clock: Clock
  /** From the QR or the link; absent on a rejoin. */
  readonly secret?: string
  readonly name?: string
  readonly save?: (state: ClientState) => Promise<void>
  /** Where received packs are kept by hash; without it the client asks for none. */
  readonly packs?: PackStore
  /** Predicts the player's own commands; without it they show as sent. */
  readonly predict?: Predictor
}

export type ClientErrorCode = 'refused' | 'protocol' | 'table' | 'closed' | 'idReused' | 'unreadable' | 'tooBig';

export class ClientError extends Error {
  override readonly name = 'ClientError';
  readonly code: ClientErrorCode;

  constructor(code: ClientErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const newClientState = (campaign: CampaignId, table: Key): ClientState => ({
  campaign,
  table,
  genesis: null,
  rotations: [],
  outbox: [],
  view: null,
});

const samePoint = (a: LogPoint | null, b: LogPoint | null): boolean => (a === null ? b === null : b !== null && a.epoch === b.epoch && a.seq === b.seq);

export class TableClient {
  readonly #options: ClientOptions;
  readonly #listeners = new Set<() => void>();
  readonly #packs: PackReceiver | null;
  readonly #older = new OlderHistory((before) => this.#send({ t: 'history', before }));
  #state: ClientState;
  #channel: Channel | null = null;
  #admission: 'member' | 'waiting' | null = null;
  #code = '';
  #closedBy: string | null = null;
  /** Commands waiting to be sent on this connection, oldest first. */
  #queue: Command[] = [];
  /** The connection the queue is being sent on. */
  #pumping: Channel | null = null;
  /** Commands sent and not yet answered. */
  readonly #inflight = new Set<CommandKey>();
  /** When the table answered each command of the last second: those are recorded, so they count against its limit. */
  #answeredAt: number[] = [];
  /** Commands of the outbox being saved, by nonce: they are sent once they are. */
  readonly #unsaved = new Map<string, Promise<void>>();
  #shown: { readonly from: ClientState, readonly shown: Shown } | null = null;

  /** Starts from a saved state. A view saved in an older format is converted. */
  constructor(state: ClientState, options: ClientOptions) {
    this.#options = options;
    this.#state = state.view ? { ...state, view: convertView(state.view, state.viewFormat ?? 1), viewFormat: STATE_SCHEMA_VERSION } : state;
    this.#packs = options.packs ? new PackReceiver(options.packs, (hash, from) => this.#send({ t: 'pack', hash, from }), () => this.#changed()) : null;
  }

  get state(): ClientState {
    return this.#state;
  }

  /** The view the table confirmed. */
  get view(): View | null {
    return this.#state.view;
  }

  /** The confirmed view with this device's commands that have no outcome yet, as predicted. */
  get shown(): Shown {
    if (this.#shown?.from !== this.#state) this.#shown = { from: this.#state, shown: shownView(this.#state.view, this.#state.outbox, this.#options.predict) };
    return this.#shown.shown;
  }

  /** Predicts the outbox again, after the predictor has changed what it knows. */
  refreshShown(): void {
    this.#shown = null;
    this.#changed();
  }

  get admission(): 'member' | 'waiting' | null {
    return this.#admission;
  }

  /** The four digits to compare with the DM's screen while waiting. */
  get code(): string {
    return this.#code;
  }

  get connected(): boolean {
    return this.#channel !== null;
  }

  /** The table's reason when it closed the last connection itself (`refused`, `closed`); null otherwise. */
  get closedBy(): string | null {
    return this.#closedBy;
  }

  get packTransfers(): readonly PackTransfer[] {
    return this.#packs?.transfers ?? [];
  }

  /** Packs the table could not give, or whose bytes did not match their hash. */
  get failedPacks(): readonly string[] {
    return this.#packs?.failed ?? [];
  }

  /** The history older than the view's, oldest first; kept while connected. */
  get olderHistory(): readonly HistoryEntry[] {
    return this.#older.entries;
  }

  get moreHistory(): boolean {
    return this.#older.more;
  }

  get askingHistory(): boolean {
    return this.#older.asking;
  }

  /** Asks the table for the entries before the oldest one known here. */
  async askHistory(): Promise<void> {
    const { view } = this.#state;
    if (view?.kind !== 'player') return;
    const sent = this.#older.askFor(view);
    this.#changed();
    try {
      await sent;
    } catch {
      // The connection is gone: the page is asked for again once it is back.
      this.#changed();
    }
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Handshakes, checks the table and resubmits the outbox. Resolves with the admission; messages are then read
   * in the background until the connection ends.
   */
  async connect(connection: Connection): Promise<'member' | 'waiting'> {
    const { key, random, secret, name } = this.#options;
    await this.#dropUnsendable();
    const { campaign, table } = this.#state;
    const noise = new IKHandshake({
      initiator: true,
      prologue: utf8Encode(`table/1${campaign}`),
      staticKey: noiseKeyPairFromSeed(key.secretKey),
      remoteStatic: noisePublicKey(fromBase64Url(table)),
      ephemeralSecret: await random.bytes(32),
    });
    const hello = {
      protocol: [PROTOCOL_VERSION, PROTOCOL_VERSION],
      campaign,
      key: toBase64Url(key.publicKey),
      ...(secret === undefined ? {} : { secret }),
      ...(name === undefined ? {} : { name }),
      known: this.#state.view?.at ?? null,
      outbox: this.#unanswered().length,
    };
    let answer: Welcome;
    try {
      answer = await this.#welcome(connection, noise, hello);
    } catch (error) {
      await connection.close().catch(() => {});
      throw error;
    }
    const channel = new Channel(connection, noise.transport(), MAX_TABLE_MESSAGE);
    this.#channel = channel;
    this.#admission = answer.admission;
    this.#code = comparisonCode(channel.handshakeHash);
    this.#closedBy = null;
    this.#queue = [];
    this.#packs?.reset();
    await channel.send({ p: PROTOCOL_VERSION, t: 'ready' });
    const alive = keepalive(
      this.#options.clock,
      () => void channel.send({ p: PROTOCOL_VERSION, t: 'ping' }).catch(() => {}),
      () => void this.#lost(channel, alive),
    );
    if (answer.admission === 'member') this.#enqueue(this.#unanswered());
    this.#changed();
    void this.#read(channel, alive);
    return answer.admission;
  }

  /** Drops what an older build kept and the table would close the connection over, at every connection again. */
  async #dropUnsendable(): Promise<void> {
    const dropped = new Map(this.#unanswered().flatMap((c) => {
      const problem = commandProblem(c);
      return problem === null ? [] : [[c, problem] as const];
    }));
    if (dropped.size === 0) return;
    await this.#set({ ...this.#state, outbox: this.#state.outbox.map((e) => (dropped.has(e.command) ? { ...e, dropped: dropped.get(e.command) ?? '' } : e)) });
  }

  async #welcome(connection: Connection, noise: IKHandshake, hello: Readonly<Record<string, unknown>>): Promise<Welcome> {
    await connection.send(noise.writeMessage1(utf8Encode(JSON.stringify(hello))));
    const second = await connection.receive();
    if (!second) throw new ClientError('closed', 'the table closed the connection');
    let answer: Welcome | Refusal;
    try {
      answer = JSON.parse(utf8Decode(noise.readMessage2(second))) as Welcome | Refusal;
    } catch {
      throw new ClientError('table', 'the answer does not come from this table');
    }
    if (answer.admission === 'refused') throw new ClientError('refused', 'the table refused this device');
    await this.#accept(answer);
    return answer;
  }

  /** Checks the welcome against what this client knows, and adopts its authority. */
  async #accept(welcome: Welcome): Promise<void> {
    const { campaign, table, genesis } = this.#state;
    if (welcome.protocol !== PROTOCOL_VERSION || welcome.campaign !== campaign) throw new ClientError('protocol', 'another protocol or campaign');
    if (genesis && genesis.sig !== welcome.genesis.sig) throw new ClientError('table', 'another authority');
    let trust: Trust;
    try {
      // Rotations already known stay known: a table that leaves one out holds a replaced authority and fails below.
      trust = [...this.#state.rotations, ...welcome.rotations].reduce(addRotation, openTrust(welcome.genesis, campaign));
    } catch {
      throw new ClientError('table', 'the authority does not verify');
    }
    const checked = checkTable(trust, { lease: welcome.lease, table, presented: { grants: welcome.grants, revocations: welcome.revocations } });
    if (!checked.ok) throw new ClientError('table', `the table does not hold this campaign: ${checked.reason}`);
    await this.#set({ ...this.#state, genesis: welcome.genesis, rotations: trust.rotations });
  }

  /**
   * Signs a command, keeps it in the outbox and sends it when connected. With the `nonce` of one in the outbox it
   * returns that one, and throws `idReused` when it is not the same command: signed again it would be another.
   * Throws `unreadable` or `tooBig`, and keeps nothing, when no table would take it.
   */
  async submit(type: string, args: Readonly<Record<string, unknown>>, options: SubmitOptions = {}): Promise<Command> {
    const now = await this.#options.clock.now();
    const nonce = options.nonce ?? (await newNonce(this.#options.random));
    // Nothing is awaited from here to the outbox, or two calls at once would both find it without the command.
    const known = this.#state.outbox.find((e) => e.command.id.nonce === nonce)?.command;
    if (known) {
      if (known.type !== type || canonicalJson(known.args as Json) !== canonicalJson(args as Json)) throw new ClientError('idReused', 'another command has this id');
      await this.#unsaved.get(nonce);
      return known;
    }
    const entry = this.#sign(type, args, options, now, nonce);
    const problem = commandProblem(entry.command);
    if (problem) throw new ClientError(problem, problem === 'tooBig' ? 'the command is too big' : 'the table could not read this command');
    const saving = this.#keep(entry);
    this.#unsaved.set(nonce, saving);
    try {
      await saving;
    } finally {
      this.#unsaved.delete(nonce);
    }
    this.#enqueue([entry.command]);
    return entry.command;
  }

  /** Puts a new command in the outbox. One that cannot be saved is taken out: whoever gave it is told it failed. */
  async #keep(entry: OutboxEntry): Promise<void> {
    try {
      await this.#set({ ...this.#state, outbox: [...this.#state.outbox, entry] });
    } catch (error) {
      // Another change may have saved it meanwhile. When this cannot be saved either, that is the same failure.
      await this.#set({ ...this.#state, outbox: this.#state.outbox.filter((e) => e !== entry) }).catch(ignore);
      this.#changed();
      throw error;
    }
  }

  /** A command on the confirmed view, or on the point given. */
  #sign(type: string, args: Readonly<Record<string, unknown>>, options: SubmitOptions, now: number, nonce: string): OutboxEntry {
    const { key } = this.#options;
    const { version = 1 } = options;
    const base = options.base ?? this.#state.view?.at;
    if (!base) throw new ClientError('closed', 'no view yet');
    const command = signCommand(
      { v: version, id: { dev: toBase64Url(key.publicKey), nonce }, campaign: this.#state.campaign, type, args, base, at: new Date(now).toISOString() },
      key.secretKey,
    );
    return { command, created: now };
  }

  /** Commands without a final outcome, oldest first: a pending one may have been decided while away. */
  #unanswered(): Command[] {
    return this.#state.outbox.filter((e) => !e.dropped && (!e.result || e.result.status === 'pending') && !this.#unsaved.has(e.command.id.nonce)).map((e) => e.command);
  }

  #enqueue(commands: readonly Command[]): void {
    if (!this.#channel || this.#admission !== 'member') return;
    const queued = new Set(this.#queue.map(commandKey));
    this.#queue.push(...commands.filter((c) => !queued.has(commandKey(c))));
    if (this.#pumping !== this.#channel) void this.#pump(this.#channel);
  }

  /**
   * Sends the queue on `channel` while it is the connection, in order: a batch waits for the answers to the one
   * before, and at most `SUBMIT_PER_SECOND` commands are answered in any second, however fast the table is.
   */
  async #pump(channel: Channel): Promise<void> {
    const { clock } = this.#options;
    this.#pumping = channel;
    try {
      while (this.#queue.length > 0 && this.#channel === channel) {
        const now = await clock.now();
        this.#answeredAt = this.#answeredAt.filter((at) => at > now - RATE_WINDOW_MS);
        const room = SUBMIT_PER_SECOND - this.#answeredAt.length;
        if (room <= 0) {
          await clock.wait((this.#answeredAt[0] ?? now) + RATE_WINDOW_MS - now);
          continue;
        }
        const batch = this.#queue.splice(0, this.#fitting(room));
        for (const command of batch) this.#inflight.add(commandKey(command));
        await channel.send({ p: PROTOCOL_VERSION, t: 'submit', commands: batch });
        await this.#answers(batch.map(commandKey), channel);
        const at = await clock.now();
        this.#answeredAt.push(...batch.map(() => at));
      }
    } catch {
      // The connection is gone; the next one resubmits the outbox.
    } finally {
      if (this.#pumping === channel) this.#pumping = null;
    }
  }

  /** How many commands of the queue, `room` at most, go in one message; never none. */
  #fitting(room: number): number {
    let bytes = 0;
    const over = this.#queue.slice(0, room).findIndex((command) => (bytes += commandBytes(command) + 1) > MAX_SUBMIT_BYTES);
    return over < 0 ? room : Math.max(1, over);
  }

  /** Resolves when the table has answered every command of `keys`, the connection ends, or the wait times out. */
  #answers(keys: readonly CommandKey[], channel: Channel): Promise<void> {
    return new Promise((done) => {
      let stop = ignore;
      const check = (): void => {
        if (this.#channel === channel && keys.some((k) => this.#inflight.has(k))) return;
        stop();
        done();
      };
      stop = this.onChange(check);
      void this.#options.clock.wait(ANSWER_TIMEOUT_MS).then(() => {
        for (const k of keys) this.#inflight.delete(k);
        check();
      });
      check();
    });
  }

  resync(): Promise<void> {
    return this.#send({ t: 'resync' });
  }

  async close(): Promise<void> {
    const channel = this.#channel;
    if (!channel) return;
    await this.#send({ t: 'bye' }).catch(() => {});
    await channel.close();
  }

  async #send(body: Record<string, unknown>): Promise<void> {
    if (!this.#channel) throw new ClientError('closed', 'not connected');
    await this.#channel.send({ p: PROTOCOL_VERSION, ...body });
  }

  async #read(channel: Channel, alive: Keepalive): Promise<void> {
    try {
      for (;;) {
        const message = (await channel.receive()) as TableMessage | null;
        if (message === null) break;
        alive.heard();
        await this.#handle(message);
      }
    } catch {
      // A tampered or malformed message ends the connection; the client reconnects.
    } finally {
      await this.#lost(channel, alive);
    }
  }

  /** The connection ended, or the table stopped answering. */
  async #lost(channel: Channel, alive: Keepalive): Promise<void> {
    alive.stop();
    if (this.#channel === channel) {
      this.#channel = null;
      this.#queue = [];
      this.#inflight.clear();
      this.#packs?.reset();
      this.#older.reset();
      this.#changed();
    }
    await channel.close().catch(() => {});
  }

  async #handle(message: TableMessage): Promise<void> {
    switch (message.t) {
      case 'view':
        await this.#confirm(message.view, message.results);
        break;
      case 'patch': {
        const current = this.#state.view;
        if (!current || !samePoint(current.at, message.patch.from)) {
          await this.resync();
          break;
        }
        await this.#confirm(message.patch.ops.length > 0 ? applyViewPatch(current, message.patch.ops) : current, message.results);
        break;
      }
      case 'admitted':
        this.#admission = 'member';
        this.#changed();
        break;
      case 'error':
        if (message.command) {
          this.#inflight.delete(message.command);
          await this.#dropped(message.command, message.code);
          this.#changed();
        }
        if (message.pack) this.#packs?.refused(message.pack, message.code);
        if (message.history) {
          this.#older.refused();
          this.#changed();
        }
        break;
      case 'history':
        this.#older.receive(message);
        this.#changed();
        break;
      case 'pack':
        await this.#packs?.receive(message);
        break;
      case 'closing':
        this.#closedBy = message.reason;
        break;
      case 'ping':
        await this.#send({ t: 'pong' });
        break;
      default:
        break;
    }
  }

  async #confirm(view: View, results: readonly CommandResult[]): Promise<void> {
    const byKey = new Map(results.map((r) => [r.command, r]));
    for (const r of results) this.#inflight.delete(r.command);
    const now = await this.#options.clock.now();
    if (view.kind === 'player') this.#older.follow(this.#state.view?.kind === 'player' ? this.#state.view : null, view);
    const outbox = this.#state.outbox
      .map((e) => {
        const result = byKey.get(commandKey(e.command));
        return result ? { ...e, result } : e;
      })
      .filter((e) => now - e.created < OUTBOX_MAX_AGE_MS);
    await this.#set({ ...this.#state, view, viewFormat: STATE_SCHEMA_VERSION, outbox, heard: now });
    if (this.#admission === 'member') await this.#packs?.askFor(view);
  }

  /** A command the table did not log. `rateLimited` is sent again later; anything else stays as dropped. */
  async #dropped(key: CommandKey, code: string): Promise<void> {
    const entry = this.#state.outbox.find((e) => commandKey(e.command) === key);
    if (!entry) return;
    if (code === 'rateLimited') {
      void this.#options.clock.wait(RATE_LIMITED_RETRY_MS).then(() => {
        if (this.#state.outbox.includes(entry)) this.#enqueue([entry.command]);
      });
      return;
    }
    const others = this.#state.outbox.filter((e) => e !== entry);
    await this.#set({ ...this.#state, outbox: [...others, { ...entry, dropped: code }] });
  }

  /**
   * After a day without reaching the table the session it last saw may have closed: the stored view keeps of the
   * other characters only what is shown outside a session. Called at start and after a failed connection.
   */
  async forgetOthersIfStale(): Promise<void> {
    const { view, heard } = this.#state;
    if (view?.kind !== 'player' || heard === undefined) return;
    if ((await this.#options.clock.now()) - heard <= STALE_VIEW_MS) return;
    await this.#set({ ...this.#state, view: outsideView(view) });
  }

  async #set(state: ClientState): Promise<void> {
    this.#state = state;
    await this.#options.save?.(state);
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
