// The client's side of a table connection: handshake, checks of the table, counters, outbox and confirmed view.
import type { SigningKeyPair } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { utf8Decode, utf8Encode } from '../encoding/utf8.ts';
import { commandKey, signCommand } from '../log/command.ts';
import type { CampaignId, Command, CommandKey, Key, LogPoint } from '../log/types.ts';
import { IKHandshake } from '../noise/ik.ts';
import { noiseKeyPairFromSeed, noisePublicKey } from '../noise/keys.ts';
import type { Clock, Connection, Random } from '../ports/types.ts';
import { Channel, comparisonCode } from '../protocol/channel.ts';
import { MAX_TABLE_MESSAGE } from '../protocol/frames.ts';
import { keepalive, type Keepalive } from '../protocol/keepalive.ts';
import { PROTOCOL_VERSION, type Refusal, type TableMessage, type Welcome } from '../protocol/messages.ts';
import type { DedupMark } from '../state/types.ts';
import { addRotation, checkTable, openTrust, type Trust } from '../trust/trust.ts';
import type { Genesis, Rotation } from '../trust/types.ts';
import { applyViewPatch } from '../views/patch.ts';
import type { CommandResult, View } from '../views/types.ts';
import { outsideView } from '../views/view.ts';
import { PackReceiver, type PackStore, type PackTransfer } from './packs.ts';
import { shownView, type Predictor, type Shown } from './shown.ts';

/** How long a command stays in the outbox when no other device confirms it stored. */
export const OUTBOX_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
/** How far the counter jumps at a start after signing. */
export const COUNTER_JUMP = 1_000_000;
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
  readonly next: number
  readonly signedSinceJump: boolean
  readonly outbox: readonly OutboxEntry[]
  readonly view: View | null
  /** The table refused a counter it recorded with other content; cleared once the user has been told. */
  readonly counterReused?: boolean
  /** When the table was last heard from, in ms since 1970. */
  readonly heard?: number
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

export type ClientErrorCode = 'refused' | 'protocol' | 'table' | 'closed';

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
  next: 1,
  signedSinceJump: false,
  outbox: [],
  view: null,
});

const highestOf = (mark: DedupMark): number => mark.reduce((max, [, hi]) => Math.max(max, hi), 0);
const samePoint = (a: LogPoint | null, b: LogPoint | null): boolean => (a === null ? b === null : b !== null && a.epoch === b.epoch && a.seq === b.seq);

export class TableClient {
  readonly #options: ClientOptions;
  readonly #listeners = new Set<() => void>();
  readonly #packs: PackReceiver | null;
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
  #shown: { readonly from: ClientState, readonly shown: Shown } | null = null;

  /** Starts from a saved state. A start after signing moves the counter up, so no number is reused. */
  constructor(state: ClientState, options: ClientOptions) {
    this.#options = options;
    this.#state = state.signedSinceJump
      ? { ...state, next: (Math.floor((state.next - 1) / COUNTER_JUMP) + 1) * COUNTER_JUMP + 1, signedSinceJump: false }
      : state;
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

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The user has been told that this device signed numbers already used. */
  async dismissCounterReused(): Promise<void> {
    const { counterReused: _seen, ...rest } = this.#state;
    await this.#set(rest);
  }

  /**
   * Handshakes, checks the table and resubmits the outbox. Resolves with the admission; messages are then read
   * in the background until the connection ends.
   */
  async connect(connection: Connection): Promise<'member' | 'waiting'> {
    const { key, random, secret, name } = this.#options;
    const { campaign, table } = this.#state;
    const noise = new IKHandshake({
      initiator: true,
      prologue: utf8Encode(`twentide/1${campaign}`),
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

  /** Checks the welcome against what this client knows, and adopts its authority and counters. */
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
    const next = Math.max(this.#state.next, highestOf(welcome.recorded) + 1);
    await this.#set({ ...this.#state, genesis: welcome.genesis, rotations: trust.rotations, next });
  }

  /** Signs a command, keeps it in the outbox and sends it when connected. */
  async submit(type: string, args: Readonly<Record<string, unknown>>, version = 1): Promise<Command> {
    const now = await this.#options.clock.now();
    // From signing to `#set` nothing awaits: two calls never take the same counter.
    const entry = this.#sign(type, args, version, now);
    await this.#set({ ...this.#state, next: entry.command.id.n + 1, signedSinceJump: true, outbox: [...this.#state.outbox, entry] });
    this.#enqueue([entry.command]);
    return entry.command;
  }

  /** A command under the next counter, on the confirmed view. */
  #sign(type: string, args: Readonly<Record<string, unknown>>, version: number, now: number): OutboxEntry {
    const { key } = this.#options;
    const base = this.#state.view?.at;
    if (!base) throw new ClientError('closed', 'no view yet');
    const command = signCommand(
      { v: version, id: { dev: toBase64Url(key.publicKey), n: this.#state.next }, campaign: this.#state.campaign, type, args, base, at: new Date(now).toISOString() },
      key.secretKey,
    );
    return { command, created: now };
  }

  /** Commands without a final outcome, oldest first: a pending one may have been decided while away. */
  #unanswered(): Command[] {
    return this.#state.outbox.filter((e) => !e.dropped && (!e.result || e.result.status === 'pending')).map((e) => e.command);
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
        const batch = this.#queue.splice(0, room);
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
    const outbox = this.#state.outbox
      .map((e) => {
        const result = byKey.get(commandKey(e.command));
        return result ? { ...e, result } : e;
      })
      .filter((e) => now - e.created < OUTBOX_MAX_AGE_MS);
    await this.#set({ ...this.#state, view, outbox, heard: now });
    if (this.#admission === 'member') await this.#packs?.askFor(view);
  }

  /**
   * A command the table did not log. `rateLimited` is sent again later; after `counterReused` (a restored copy or
   * a copied key) it is signed again under a new counter and the user is told; anything else stays as dropped.
   */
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
    // Logged long ago and folded into a checkpoint: the view already holds what it did.
    if (code === 'folded') {
      await this.#set({ ...this.#state, outbox: others });
      return;
    }
    if (code !== 'counterReused' || !this.#state.view) {
      await this.#set({ ...this.#state, outbox: [...others, { ...entry, dropped: code }] });
      return;
    }
    const { type, args, v } = entry.command;
    const again = this.#sign(type, args, v, await this.#options.clock.now());
    const outbox = this.#state.outbox.filter((e) => e !== entry);
    await this.#set({ ...this.#state, next: again.command.id.n + 1, signedSinceJump: true, outbox: [...outbox, again], counterReused: true });
    this.#enqueue([again.command]);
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
