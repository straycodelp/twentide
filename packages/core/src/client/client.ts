// The client's side of a table connection: handshake, checks of the table, outbox and confirmed view.
import type { SigningKeyPair } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { utf8Decode, utf8Encode } from '../encoding/utf8.ts';
import { commandKey, signCommand } from '../log/command.ts';
import type { CampaignId, Command, CommandKey, Key, LogPoint } from '../log/types.ts';
import { IKHandshake } from '../noise/ik.ts';
import { noiseKeyPairFromSeed, noisePublicKey } from '../noise/keys.ts';
import { packHashOfBytes } from '../packs/file.ts';
import type { Clock, Connection, Random, Storage } from '../ports/types.ts';
import { Channel, comparisonCode } from '../protocol/channel.ts';
import { MAX_TABLE_MESSAGE } from '../protocol/frames.ts';
import { keepalive, type Keepalive } from '../protocol/keepalive.ts';
import {
  MAX_COMMANDS_PER_SUBMIT,
  MAX_PACK_PARTS,
  PACK_PART,
  PACK_WINDOW,
  PROTOCOL_VERSION,
  type Refusal,
  type TableMessage,
  type Welcome,
} from '../protocol/messages.ts';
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
  /** Where received packs are kept by hash; without it the client asks for none. */
  readonly packs?: Pick<Storage, 'getPack' | 'putPack'>
}

/** A pack being received. */
export interface PackTransfer {
  readonly hash: string
  readonly received: number
  /** Unknown until the first part arrives. */
  readonly parts: number | null
}

type PackPart = Extract<TableMessage, { t: 'pack' }>;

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
const packsOf = (v: View): string[] => Object.values(v.kind === 'dm' ? v.state.campaign.packs : v.campaign.packs);

function join(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export class TableClient {
  readonly #options: ClientOptions;
  readonly #listeners = new Set<() => void>();
  #state: ClientState;
  #channel: Channel | null = null;
  #admission: 'member' | 'waiting' | null = null;
  #code = '';
  #closedBy: string | null = null;
  /** Packs known to be stored. */
  readonly #have = new Set<string>();
  /** Parts received so far; kept across reconnections, so a transfer resumes. */
  readonly #incoming = new Map<string, { parts: number, chunks: Uint8Array[] }>();
  /** Packs asked for on this connection, with the part the request started from. */
  readonly #asked = new Map<string, number>();
  readonly #failed = new Set<string>();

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

  /** The table's reason when it closed the last connection itself (`refused`, `closed`); null otherwise. */
  get closedBy(): string | null {
    return this.#closedBy;
  }

  get packTransfers(): readonly PackTransfer[] {
    const hashes = new Set([...this.#asked.keys(), ...this.#incoming.keys()]);
    return [...hashes].map((hash) => {
      const incoming = this.#incoming.get(hash);
      return { hash, received: incoming?.chunks.length ?? 0, parts: incoming?.parts ?? null };
    });
  }

  /** Packs the table could not give, or whose bytes did not match their hash. */
  get failedPacks(): readonly string[] {
    return [...this.#failed];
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
    this.#closedBy = null;
    this.#asked.clear();
    await channel.send({ p: PROTOCOL_VERSION, t: 'ready' });
    const alive = keepalive(
      this.#options.clock,
      () => void channel.send({ p: PROTOCOL_VERSION, t: 'ping' }).catch(() => {}),
      () => void this.#lost(channel, alive),
    );
    if (answer.admission === 'member') await this.#resubmit();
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
      this.#asked.clear();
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
        if (message.command) await this.#dropped(message.command, message.code);
        if (message.pack) this.#refusedPack(message.pack, message.code);
        break;
      case 'pack':
        await this.#receivePack(message);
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
    const now = await this.#options.clock.now();
    const outbox = this.#state.outbox
      .map((e) => {
        const result = byKey.get(commandKey(e.command));
        return result ? { ...e, result } : e;
      })
      .filter((e) => now - e.created < OUTBOX_MAX_AGE_MS);
    await this.#set({ ...this.#state, view, outbox });
    await this.#askForPacks(view);
  }

  /** Asks for each pack the view pins that is not stored, from the part already received. */
  async #askForPacks(view: View): Promise<void> {
    const store = this.#options.packs;
    if (!store || this.#admission !== 'member') return;
    for (const hash of packsOf(view)) {
      if (this.#have.has(hash) || this.#asked.has(hash) || this.#failed.has(hash)) continue;
      if (await store.getPack(hash)) {
        this.#have.add(hash);
        continue;
      }
      await this.#askPack(hash, this.#incoming.get(hash)?.chunks.length ?? 0);
    }
  }

  async #askPack(hash: string, from: number): Promise<void> {
    this.#asked.set(hash, from);
    this.#changed();
    await this.#send({ t: 'pack', hash, from });
  }

  #refusedPack(hash: string, code: string): void {
    this.#asked.delete(hash);
    if (code === 'pack') {
      this.#incoming.delete(hash);
      this.#failed.add(hash);
    }
    this.#changed();
  }

  /** Keeps a part in order; the whole pack is stored only if its bytes match its hash. */
  async #receivePack(message: PackPart): Promise<void> {
    const { hash, part, parts, data } = message;
    const from = this.#asked.get(hash);
    if (from === undefined || !Number.isInteger(parts) || parts < 1 || parts > MAX_PACK_PARTS) return;
    const transfer = this.#incoming.get(hash) ?? { parts, chunks: [] };
    if (transfer.parts !== parts || part !== transfer.chunks.length) return;
    const bytes = fromBase64Url(data);
    if (bytes.length > PACK_PART) return;
    transfer.chunks.push(bytes);
    this.#incoming.set(hash, transfer);
    if (transfer.chunks.length < parts) {
      if (transfer.chunks.length === from + PACK_WINDOW) await this.#askPack(hash, transfer.chunks.length);
      else this.#changed();
      return;
    }
    this.#incoming.delete(hash);
    this.#asked.delete(hash);
    const whole = join(transfer.chunks);
    if (packHashOfBytes(whole) === hash && this.#options.packs) {
      await this.#options.packs.putPack(hash, whole);
      this.#have.add(hash);
    } else {
      this.#failed.add(hash);
    }
    this.#changed();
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
