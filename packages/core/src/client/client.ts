// The client's side of a table connection: handshake, checks of the table, outbox and confirmed view.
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
import { MAX_COMMANDS_PER_SUBMIT, PROTOCOL_VERSION, type Refusal, type TableMessage, type Welcome } from '../protocol/messages.ts';
import type { DedupMark } from '../state/types.ts';
import { addRotation, checkTable, openTrust, type Trust } from '../trust/trust.ts';
import type { Genesis, Rotation } from '../trust/types.ts';
import { applyViewPatch } from '../views/patch.ts';
import type { CommandResult, View } from '../views/types.ts';

/** How long a command stays in the outbox when no other device confirms it stored. */
export const OUTBOX_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
/** How far the counter jumps at a start after signing. */
export const COUNTER_JUMP = 1_000_000;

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
}

export interface ClientOptions {
  readonly key: SigningKeyPair
  readonly random: Random
  readonly clock: Clock
  /** From the QR or the link; absent on a rejoin. */
  readonly secret?: string
  readonly name?: string
  readonly save?: (state: ClientState) => Promise<void>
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
  #state: ClientState;
  #channel: Channel | null = null;
  #admission: 'member' | 'waiting' | null = null;
  #code = '';

  /** Starts from a saved state. A start after signing moves the counter up, so no number is reused. */
  constructor(state: ClientState, options: ClientOptions) {
    this.#options = options;
    this.#state = state.signedSinceJump
      ? { ...state, next: (Math.floor((state.next - 1) / COUNTER_JUMP) + 1) * COUNTER_JUMP + 1, signedSinceJump: false }
      : state;
  }

  get state(): ClientState {
    return this.#state;
  }

  get view(): View | null {
    return this.#state.view;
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
    await channel.send({ p: PROTOCOL_VERSION, t: 'ready' });
    if (answer.admission === 'member') await this.#resubmit();
    this.#changed();
    void this.#read(channel);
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
      trust = welcome.rotations.reduce(addRotation, openTrust(welcome.genesis, campaign));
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
    const { key, clock } = this.#options;
    const base = this.#state.view?.at;
    if (!base) throw new ClientError('closed', 'no view yet');
    const n = this.#state.next;
    const command = signCommand(
      { v: version, id: { dev: toBase64Url(key.publicKey), n }, campaign: this.#state.campaign, type, args, base, at: new Date(await clock.now()).toISOString() },
      key.secretKey,
    );
    const entry: OutboxEntry = { command, created: await clock.now() };
    await this.#set({ ...this.#state, next: n + 1, signedSinceJump: true, outbox: [...this.#state.outbox, entry] });
    if (this.#channel && this.#admission === 'member') await this.#send({ t: 'submit', commands: [command] });
    return command;
  }

  /** Commands without a final outcome, oldest first: a pending one may have been decided while away. */
  #unanswered(): Command[] {
    return this.#state.outbox.filter((e) => !e.dropped && (!e.result || e.result.status === 'pending')).map((e) => e.command);
  }

  async #resubmit(): Promise<void> {
    const commands = this.#unanswered();
    for (let i = 0; i < commands.length; i += MAX_COMMANDS_PER_SUBMIT) {
      await this.#send({ t: 'submit', commands: commands.slice(i, i + MAX_COMMANDS_PER_SUBMIT) });
    }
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

  async #read(channel: Channel): Promise<void> {
    try {
      for (;;) {
        const message = (await channel.receive()) as TableMessage | null;
        if (message === null) break;
        await this.#handle(message);
      }
    } catch {
      // A tampered or malformed message ends the connection; the client reconnects.
    } finally {
      if (this.#channel === channel) this.#channel = null;
      await channel.close().catch(() => {});
      this.#changed();
    }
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
        if (message.command) await this.#dropped(message.command, message.code);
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
    const now = await this.#options.clock.now();
    const outbox = this.#state.outbox
      .map((e) => {
        const result = byKey.get(commandKey(e.command));
        return result ? { ...e, result } : e;
      })
      .filter((e) => now - e.created < OUTBOX_MAX_AGE_MS);
    await this.#set({ ...this.#state, view, outbox });
  }

  /** A dropped command: re-signed under a new counter after `counterReused`, otherwise kept as dropped. */
  async #dropped(key: CommandKey, code: string): Promise<void> {
    const entry = this.#state.outbox.find((e) => commandKey(e.command) === key);
    if (!entry) return;
    const others = this.#state.outbox.filter((e) => e !== entry);
    if (code !== 'counterReused') {
      await this.#set({ ...this.#state, outbox: [...others, { ...entry, dropped: code }] });
      return;
    }
    await this.#set({ ...this.#state, outbox: others });
    const { type, args, v } = entry.command;
    await this.submit(type, args, v);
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
