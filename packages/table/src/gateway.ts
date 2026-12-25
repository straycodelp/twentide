// Connections to the table: the Noise handshake, admission, and each client's view.
import {
  canActAsDm,
  Channel,
  commandKey,
  comparisonCode,
  decidedKey,
  diffViews,
  fromBase64Url,
  historyPage,
  IKHandshake,
  keepalive,
  keyId,
  MAX_CLIENT_MESSAGE,
  noiseKeyPairFromSeed,
  noisePublicKey,
  PACK_PART,
  PACK_WINDOW,
  parseClientMessage,
  parseHello,
  PROTOCOL_VERSION,
  recentHistory,
  resultFor,
  sameKey,
  seenState,
  toBase64Url,
  utf8Decode,
  utf8Encode,
  view,
  type CampaignId,
  type CampaignState,
  type CharacterId,
  type Clock,
  type Command,
  type DeviceEntry,
  type CommandResult,
  type Connection,
  type DerivedSheet,
  type Fact,
  type Genesis,
  type Hello,
  type Keepalive,
  type Key,
  type LogPoint,
  type PersonId,
  type Presented,
  type Random,
  type Refusal,
  type Rotation,
  type SigningKeyPair,
  type TableMessage,
  type Trust,
  type View,
  type Viewer,
  type ViewHistoryOptions,
  type Welcome,
} from '@twentide/core';
import { RateLimiter } from './rate-limit.ts';
import { SendQueue } from './send-queue.ts';
import type { Table } from './table.ts';

export const HANDSHAKE_TIMEOUT_MS = 30_000;
export const SESSION_SEND_LIMIT = 4096;
/** Bytes that may wait to go out on one connection: a pack window and the views around it. */
export const SESSION_SEND_BYTES = 32 * 1024 * 1024;
/** Connections that have not said anything yet: past these, the one silent for longest gives its place to a new one. */
export const MAX_SILENT = 64;
/** Handshakes of devices that are not members, answered and not yet followed by a transport message. */
export const MAX_HALF_OPEN = 8;
export const MAX_WAITING = 8;
export const MAX_BACKOFF_MS = 60_000;
/** Quiet time after which one abandoned attempt is forgiven. */
export const STRIKE_DECAY_MS = 30_000;
/** Devices whose abandoned attempts are remembered one by one. */
const STRUCK_KEPT = 64;
/** How often a device may come back and leave before it slows the others too: a page loaded again, a phone that slept. */
export const FREE_RETURNS = 3;
/** Abandoned attempts after which the DM is told that someone is trying to join. */
export const ATTEMPTS_ALERT = 20;
/** How long a request may wait for the DM before it is closed. */
export const WAITING_TIMEOUT_MS = 10 * 60_000;
/** How long a pause waits for the devices to be told. */
export const PAUSE_TIMEOUT_MS = 1000;
/** Commands one device may hand to the table per second, before they reach its queue. */
export const DEVICE_INPUT_PER_SECOND = 60;
/** Requests for older history one device may make per second: each reads the whole log, one at a time. */
export const HISTORY_PER_SECOND = 2;
/** Facts of the open session the views' history is made from. */
export const RECENT_FACTS = 300;
/** How long as JSON these may be all together: they are kept whole. */
export const RECENT_LENGTH = 4 * 1024 * 1024;
/** Handshake ephemerals remembered per member device, to tell a replayed `Hello` from a new one. */
const EPHEMERALS_KEPT = 64;
const EPHEMERAL_BYTES = 32;

export interface GatewayOptions {
  readonly table: Table
  readonly key: SigningKeyPair
  readonly campaign: CampaignId
  readonly trust: Trust
  readonly genesis: Genesis
  readonly rotations: readonly Rotation[]
  /** Grants and revocations sent in `Welcome` and used to recognise DM devices. */
  readonly presented: Presented
  /** The secret of the invitation; `renewSecret` changes it. */
  readonly secret: string
  readonly random: Random
  readonly clock: Clock
  /** Derived sheets for the views; called once per fact. */
  readonly derive: (state: CampaignState) => Readonly<Record<CharacterId, DerivedSheet>>
  readonly playerPacks: ReadonlySet<string>
  /** The category of a command type: which commands the others see in the history. */
  readonly categoryOf: ViewHistoryOptions['categoryOf']
  /** The bytes of a pack by hash; served only for the packs in a connection's view. */
  readonly packBytes?: (hash: string) => Promise<Uint8Array | null>
}

/** Abandoned attempts not yet forgiven, and when the last was. */
interface Strikes {
  readonly count: number
  readonly at: number
}

/** Those of one device, and how many times it came back after the first. */
interface Struck extends Strikes {
  readonly returns: number
}

const NO_STRIKES: Strikes = { count: 0, at: 0 };

const struckAgain = (strikes: Strikes, now: number): Strikes => ({ count: forgiven(strikes, now).count + 1, at: now });

/** `strikes` less one for each quiet half minute since. */
function forgiven(strikes: Strikes, now: number): Strikes {
  const quiet = Math.floor((now - strikes.at) / STRIKE_DECAY_MS);
  return quiet <= 0 || strikes.count === 0 ? strikes : { count: Math.max(0, strikes.count - quiet), at: strikes.at + quiet * STRIKE_DECAY_MS };
}

/** What the DM's window shows about attempts to join. */
export interface JoinAlerts {
  /** Abandoned handshakes and requests that left without being admitted, in this opening of the table. */
  readonly attempts: number
  /** Pairs of waiting requests refused because they showed the same code. */
  readonly collisions: number
  readonly suspicious: boolean
}

/** A device waiting for the DM, shown with its comparison code. */
export interface WaitingRequest {
  readonly key: Key
  readonly name: string
  readonly code: string
}

/** What whoever passes a connection on knows of the person behind it. */
export interface Vouched {
  /**
   * Has the DM's side admit a device that asks to join, when it is known to be of one of the players. Never rejects:
   * one that is not admitted waits for the DM like any other. Absent when nobody knows whose it is.
   */
  readonly admit?: (device: Key) => Promise<void>
  /** The device on the connection may enter: whatever came before, anybody could have sent. */
  readonly admitted?: () => void
  /** A device of this player is on the connection, now admitted. */
  readonly joined: (person: PersonId, name: string) => void
}

/** The hashes of the packs a view pins. */
const packsOf = (v: View): string[] => Object.values(v.kind === 'dm' ? v.state.campaign.packs : v.campaign.packs);

const deviceOf = (state: CampaignState, id: string | null): DeviceEntry | undefined =>
  id !== null && Object.hasOwn(state.devices, id) ? state.devices[id] : undefined;

/** A device admitted, not revoked, and of someone still in the campaign. */
const isMemberDevice = (entry: DeviceEntry | undefined, state: CampaignState): boolean =>
  entry !== undefined && !entry.revoked && Object.hasOwn(state.members, entry.person);

const lengthOf = (fact: Fact): number => JSON.stringify(fact).length;

/** A fact as the views' history keeps it, with its length. */
interface Recent {
  readonly fact: Fact
  readonly length: number
}

/** The last of `facts` that may be kept. */
function lastOf(facts: readonly Recent[]): readonly Recent[] {
  const last = facts.slice(-RECENT_FACTS);
  let length = last.reduce((sum, f) => sum + f.length, 0);
  let from = 0;
  for (const f of last) {
    if (length <= RECENT_LENGTH) break;
    length -= f.length;
    from++;
  }
  return from === 0 ? last : last.slice(from);
}

const message = (body: Record<string, unknown>): TableMessage => ({ p: PROTOCOL_VERSION, ...body }) as TableMessage;

/** One authenticated connection. */
class Session {
  readonly id: string
  readonly key: Key
  readonly channel: Channel
  readonly queue: SendQueue
  readonly code: string
  readonly name: string
  readonly alive: Keepalive
  /** Grants and revocations presented to the gateway do not change while it runs. */
  readonly isDm: boolean
  readonly vouched: Vouched | null
  admitted: boolean
  last: View | null = null

  constructor(channel: Channel, connection: Connection, hello: Hello, admitted: boolean, isDm: boolean, clock: Clock, vouched: Vouched | null, onDrop: () => void) {
    this.id = toBase64Url(channel.remoteStatic);
    this.key = hello.key;
    this.channel = channel;
    this.queue = new SendQueue(connection, SESSION_SEND_LIMIT, onDrop, SESSION_SEND_BYTES);
    this.code = comparisonCode(channel.handshakeHash);
    this.name = hello.name ?? '';
    this.admitted = admitted;
    this.isDm = isDm;
    this.vouched = vouched;
    this.alive = keepalive(clock, () => this.send({ t: 'ping' }), () => this.queue.drop());
  }

  send(body: Record<string, unknown>): void {
    for (const frame of this.channel.seal(message(body))) this.queue.push(frame);
  }
}

export class Gateway {
  readonly #options: GatewayOptions;
  readonly #sessions = new Set<Session>();
  readonly #listeners = new Set<() => void>();
  #unwatch: (() => void) | null = null;
  #derived: Readonly<Record<CharacterId, DerivedSheet>> = {};
  /** The sheets that may go to players, with the items not identified as they look. */
  #seen: Readonly<Record<CharacterId, DerivedSheet>> = {};
  /** What a new device must know to ask to join. */
  #secret: string;
  /** The connections still to send their first message, oldest first. */
  readonly #silent = new Set<Connection>();
  #halfOpen = 0;
  readonly #memberHalfOpen = new Map<string, Connection>();
  /**
   * Slows every stranger but those with returns left: one for each new device that abandoned an attempt, and for each
   * return past the free ones. A device that tries again and again for a code of its choice is slowed as many would be.
   */
  #strikes = NO_STRIKES;
  /** By device: one with returns left slows only itself. */
  readonly #struck = new Map<string, Struck>();
  #attempts = 0;
  #collisions = 0;
  readonly #ephemerals = new Map<string, string[]>();
  readonly #input = new RateLimiter(DEVICE_INPUT_PER_SECOND);
  readonly #historyAsked = new RateLimiter(HISTORY_PER_SECOND);
  /** The last facts of the open session, oldest first. */
  #recent: readonly Recent[] = [];

  private constructor(options: GatewayOptions) {
    this.#options = options;
    this.#secret = options.secret;
  }

  static async start(options: GatewayOptions): Promise<Gateway> {
    const gateway = new Gateway(options);
    gateway.#unwatch = await options.table.watch(
      (fact, state) => gateway.#onFact(fact, state),
      (state) => {
        gateway.#deriveFrom(state);
      },
    );
    // In the table's queue: a fact recorded since `watch` is in the log it reads.
    await options.table.readRecent({ count: RECENT_FACTS, length: RECENT_LENGTH }, (facts) => {
      const epoch = facts.at(-1)?.epoch;
      gateway.#recent = facts.filter((f) => f.epoch === epoch).map((fact) => ({ fact, length: lengthOf(fact) }));
    });
    return gateway;
  }

  #deriveFrom(state: CampaignState): void {
    this.#derived = this.#options.derive(state);
    this.#seen = this.#options.derive(seenState(state));
  }

  /** Devices waiting for the DM. */
  get waiting(): readonly WaitingRequest[] {
    return [...this.#sessions].filter((s) => !s.admitted).map((s) => ({ key: s.key, name: s.name, code: s.code }));
  }

  /** Whether an admitted device is at the table now; `id` as the state names it. */
  isConnected(id: string): boolean {
    return [...this.#sessions].some((s) => s.admitted && s.id === id);
  }

  get alerts(): JoinAlerts {
    return { attempts: this.#attempts, collisions: this.#collisions, suspicious: this.#attempts >= ATTEMPTS_ALERT };
  }

  /** Calls `listener` when the waiting list or the alerts change. */
  onWaiting(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** From now on only `secret` lets a new device ask to join. Members and the requests already waiting stay. */
  renewSecret(secret: string): void {
    this.#secret = secret;
  }

  /** Turns a waiting device away. */
  refuse(key: Key): void {
    for (const s of this.#sessions) if (!s.admitted && s.key === key) this.#turnAway(s);
  }

  /** Tells a waiting device it was refused, so it does not ask again by itself, and closes its connection. */
  #turnAway(session: Session): void {
    session.send({ t: 'closing', reason: 'refused' });
    void session.queue.finish();
  }

  #abandoned(id: string): void {
    this.#attempts++;
    this.#notify();
    void this.#options.clock.now().then((now) => {
      const own = this.#struck.get(id);
      const returns = own === undefined ? 0 : own.returns + 1;
      if (own === undefined || returns > FREE_RETURNS) this.#strikes = struckAgain(this.#strikes, now);
      this.#struck.delete(id);
      this.#struck.set(id, { ...struckAgain(own ?? NO_STRIKES, now), returns });
      const [oldest] = this.#struck.keys();
      if (this.#struck.size > STRUCK_KEPT && oldest !== undefined) this.#struck.delete(oldest);
    });
  }

  #forgive(): void {
    this.#strikes = NO_STRIKES;
    this.#struck.clear();
  }

  async #backoff(id: string): Promise<number> {
    const now = await this.#options.clock.now();
    const own = this.#struck.get(id);
    const everyone = own === undefined || own.returns >= FREE_RETURNS ? forgiven(this.#strikes, now).count : 0;
    const count = Math.max(everyone, own === undefined ? 0 : forgiven(own, now).count);
    return count === 0 ? 0 : Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (count - 1));
  }

  stop(): void {
    this.#unwatch?.();
    for (const s of this.#sessions) this.#drop(s);
  }

  /**
   * Stops the table and tells every device, which keeps what it shows: `paused` when it will be back, as for an update,
   * `closed` when these devices will not find it again.
   */
  async pause(reason: 'paused' | 'closed' = 'paused'): Promise<void> {
    const told = [...this.#sessions].map((session) => {
      session.send({ t: 'closing', reason });
      return session.queue.finish();
    });
    await Promise.race([Promise.all(told), this.#options.clock.wait(PAUSE_TIMEOUT_MS)]);
    this.stop();
  }

  /** Runs one connection to its end. Never throws. */
  async accept(connection: Connection, vouched: Vouched | null = null): Promise<void> {
    let session: Session | null = null;
    try {
      session = await this.#handshake(connection, vouched);
      if (session) await this.#serve(session);
    } catch {
      // A malformed or hostile peer: the connection is closed below.
    } finally {
      if (session) this.#drop(session);
      else await connection.close().catch(() => {});
    }
  }

  async #within<T>(work: Promise<T>): Promise<T> {
    const timeout = this.#options.clock.wait(HANDSHAKE_TIMEOUT_MS).then(() => {
      throw new Error('timeout');
    });
    return Promise.race([work, timeout]);
  }

  /** A device speaks as soon as it is connected: when too many are silent, the oldest is the one that will not. */
  async #firstMessage(connection: Connection): Promise<Uint8Array | null> {
    const [oldest] = this.#silent;
    if (oldest && this.#silent.size >= MAX_SILENT) {
      this.#silent.delete(oldest);
      void oldest.close().catch(() => {});
    }
    this.#silent.add(connection);
    try {
      return await this.#within(connection.receive());
    } finally {
      this.#silent.delete(connection);
    }
  }

  async #handshake(connection: Connection, vouched: Vouched | null): Promise<Session | null> {
    const { key, campaign, random } = this.#options;
    const first = await this.#firstMessage(connection);
    if (!first) return null;
    const noise = new IKHandshake({
      initiator: false,
      prologue: utf8Encode(`table/1${campaign}`),
      staticKey: noiseKeyPairFromSeed(key.secretKey),
      ephemeralSecret: await random.bytes(32),
    });
    const hello = parseHello(JSON.parse(utf8Decode(noise.readMessage1(first))) as unknown);
    const admission = await this.#admission(hello, noise.remoteStaticKey());
    if (admission === 'refused') {
      await connection.send(noise.writeMessage2(utf8Encode(JSON.stringify({ protocol: PROTOCOL_VERSION, admission } satisfies Refusal))));
      return null;
    }
    const id = toBase64Url(noise.remoteStaticKey());
    if (admission === 'member') {
      if (this.#replayed(id, toBase64Url(first.subarray(0, EPHEMERAL_BYTES)))) return null;
      return this.#memberHandshake(id, connection, noise, hello, vouched);
    }
    // Strangers with the secret: a bounded number at once, and slower after each abandoned attempt.
    if (this.#halfOpen >= MAX_HALF_OPEN) return null;
    this.#halfOpen++;
    try {
      const delay = await this.#backoff(id);
      if (delay > 0) await this.#options.clock.wait(delay);
      const session = await this.#complete(connection, noise, hello, admission, vouched);
      if (!session) this.#abandoned(id);
      return session;
    } catch (error) {
      this.#abandoned(id);
      throw error;
    } finally {
      this.#halfOpen--;
    }
  }

  /** Whether a member's handshake reuses an ephemeral already seen: a replay, which must not displace anything. */
  #replayed(id: string, ephemeral: string): boolean {
    const seen = this.#ephemerals.get(id) ?? [];
    if (seen.includes(ephemeral)) return true;
    this.#ephemerals.set(id, [...seen.slice(-(EPHEMERALS_KEPT - 1)), ephemeral]);
    return false;
  }

  /** A member has one half-open handshake, and a newer one, never a replayed one, replaces it. */
  async #memberHandshake(id: string, connection: Connection, noise: IKHandshake, hello: Hello, vouched: Vouched | null): Promise<Session | null> {
    const older = this.#memberHalfOpen.get(id);
    this.#memberHalfOpen.set(id, connection);
    await older?.close().catch(() => {});
    try {
      return await this.#complete(connection, noise, hello, 'member', vouched);
    } finally {
      if (this.#memberHalfOpen.get(id) === connection) this.#memberHalfOpen.delete(id);
    }
  }

  /** Sends the `Welcome` and waits for the first transport message: before it, nothing of the `Hello` shows. */
  async #complete(connection: Connection, noise: IKHandshake, hello: Hello, admission: 'member' | 'waiting', vouched: Vouched | null): Promise<Session | null> {
    await connection.send(noise.writeMessage2(utf8Encode(JSON.stringify(await this.#welcome(hello, admission)))));
    const channel = new Channel(connection, noise.transport(), MAX_CLIENT_MESSAGE);
    const raw = await this.#within(channel.receive());
    if (raw === null || parseClientMessage(raw).t !== 'ready') return null;
    // Before it waits, so the DM is not asked.
    if (admission === 'waiting' && vouched?.admit) await this.#within(vouched.admit(hello.key));
    const { trust, presented, clock } = this.#options;
    const isDm = canActAsDm(trust, hello.key, presented);
    const session = new Session(channel, connection, hello, admission === 'member', isDm, clock, vouched, () => this.#forget(session));
    this.#replaceOlder(session);
    const promoted = await this.#options.table.read((state) => this.#enter(session, state));
    if (promoted) this.#notify();
    else if (!session.admitted && this.#waitingCount() > MAX_WAITING) this.#noRoom(session);
    else if (!session.admitted) this.#arrived(session);
    return session;
  }

  /** Too many are waiting: the device is told, and leaving does not count as an abandoned attempt. */
  #noRoom(session: Session): void {
    this.#sessions.delete(session);
    session.send({ t: 'closing', reason: 'full' });
    void session.queue.finish();
  }

  /**
   * Inside the table's queue, so no fact falls between joining and the first view. A device the DM admitted
   * while it was still completing the handshake enters as admitted. Returns whether it was promoted so.
   */
  #enter(session: Session, state: CampaignState): boolean {
    this.#sessions.add(session);
    const allowed = this.#allowed(session, state);
    const promoted = !session.admitted && allowed;
    if (promoted) {
      session.admitted = true;
      this.#forgive();
      session.send({ t: 'admitted' });
    }
    if (!session.admitted) return false;
    if (!allowed) {
      this.#drop(session);
      return false;
    }
    const full = this.#viewOf(session, state);
    session.last = full;
    session.send({ t: 'view', view: full, results: [] });
    this.#tellJoined(session, state);
    return promoted;
  }

  #tellJoined({ id, vouched }: Session, state: CampaignState): void {
    vouched?.admitted?.();
    const person = deviceOf(state, id)?.person;
    const member = person === undefined ? undefined : state.members[person];
    if (person !== undefined && member?.role === 'player') vouched?.joined(person, member.name);
  }

  /** A request the DM has not answered in time is closed, as abandoned, so it does not hold a waiting place. */
  async #expire(session: Session): Promise<void> {
    await this.#options.clock.wait(WAITING_TIMEOUT_MS);
    if (!this.#sessions.has(session) || session.admitted) return;
    session.send({ t: 'closing', reason: 'expired' });
    void session.queue.finish();
  }

  #waitingCount(): number {
    let count = 0;
    for (const s of this.#sessions) if (!s.admitted) count++;
    return count;
  }

  /** A new waiting request. Two showing the same code are both refused: the DM could not tell them apart. */
  #arrived(session: Session): void {
    const twin = [...this.#sessions].find((s) => s !== session && !s.admitted && s.code === session.code);
    if (twin) {
      this.#collisions++;
      this.#turnAway(twin);
      this.#turnAway(session);
    }
    void this.#expire(session);
    this.#notify();
  }

  async #admission(hello: Hello, remote: Uint8Array): Promise<'member' | 'waiting' | 'refused'> {
    const { campaign, trust, presented, table } = this.#options;
    const [low, high] = hello.protocol;
    if (hello.campaign !== campaign || low > PROTOCOL_VERSION || high < PROTOCOL_VERSION) return 'refused';
    let own: Uint8Array;
    try {
      own = noisePublicKey(fromBase64Url(hello.key));
    } catch {
      return 'refused';
    }
    if (!sameKey(own, remote)) return 'refused';
    const [entry, member] = await table.read((state) => {
      const found = deviceOf(state, keyId(hello.key));
      return [found, isMemberDevice(found, state)] as const;
    });
    if (entry?.revoked) return 'refused';
    if (member || canActAsDm(trust, hello.key, presented)) return 'member';
    // A device of someone removed from the campaign does not ask again with the secret.
    if (entry) return 'refused';
    return hello.secret !== undefined && hello.secret === this.#secret ? 'waiting' : 'refused';
  }

  async #welcome(hello: Hello, admission: 'member' | 'waiting'): Promise<Welcome> {
    const { table, genesis, rotations, presented, campaign } = this.#options;
    return {
      protocol: PROTOCOL_VERSION,
      admission,
      campaign,
      lease: table.lease,
      genesis,
      rotations,
      grants: presented.grants,
      revocations: presented.revocations,
    };
  }

  /** A member's device has at most one session: a newer one replaces the older. */
  #replaceOlder(session: Session): void {
    for (const s of this.#sessions) if (s.id === session.id) this.#drop(s);
  }

  async #serve(session: Session): Promise<void> {
    for (;;) {
      const raw = await session.channel.receive();
      if (raw === null) return;
      session.alive.heard();
      const msg = parseClientMessage(raw);
      switch (msg.t) {
        case 'submit':
          await this.#submit(session, msg.commands);
          break;
        case 'resync':
          if (session.admitted) await this.#sendFull(session);
          break;
        case 'history':
          await this.#sendHistory(session, msg.before);
          break;
        case 'pack':
          await this.#sendPack(session, msg.hash, msg.from);
          break;
        case 'ping':
          session.send({ t: 'pong' });
          break;
        case 'bye':
          return;
        default:
          break;
      }
    }
  }

  async #submit(session: Session, commands: readonly Command[]): Promise<void> {
    for (const command of commands) {
      const key = commandKey(command);
      if (!session.admitted) {
        session.send({ t: 'error', code: 'waiting', command: key });
        continue;
      }
      // The key exactly as the session presented it: one device, one spelling.
      if (command.id.dev !== session.key) {
        session.send({ t: 'error', code: 'device', command: key });
        continue;
      }
      if (!this.#input.allow(session.id, await this.#options.clock.now())) {
        session.send({ t: 'error', code: 'rateLimited', command: key });
        continue;
      }
      const submitted = await this.#options.table.submit(command);
      if (submitted.kind === 'drop') session.send({ t: 'error', code: submitted.code, command: key });
      else if (submitted.kind === 'duplicate') this.#sendResults(session, [submitted.fact]);
    }
  }

  /** One window of a pack, from part `from`. A session waits for it before its next message is read. */
  async #sendPack(session: Session, hash: string, from: number): Promise<void> {
    if (!session.admitted) return session.send({ t: 'error', code: 'waiting', pack: hash });
    const bytes = session.last && packsOf(session.last).includes(hash) ? await this.#options.packBytes?.(hash) : null;
    if (!bytes) return session.send({ t: 'error', code: 'pack', pack: hash });
    const parts = Math.max(1, Math.ceil(bytes.length / PACK_PART));
    for (let part = from; part < Math.min(parts, from + PACK_WINDOW); part++) {
      const data = toBase64Url(bytes.subarray(part * PACK_PART, (part + 1) * PACK_PART));
      session.send({ t: 'pack', hash, part, parts, data });
    }
  }

  /** One page of the history older than `before`, as the session may see it now. */
  async #sendHistory(session: Session, before: LogPoint | null): Promise<void> {
    if (!session.admitted) return session.send({ t: 'error', code: 'waiting', history: true });
    if (!this.#historyAsked.allow(session.id, await this.#options.clock.now())) return session.send({ t: 'error', code: 'rateLimited', history: true });
    const { table } = this.#options;
    const [state, at] = await table.read((now) => [now, table.at] as const);
    const page = await historyPage(state, table.log, { before, at }, this.#viewerOf(session, state), this.#options);
    // It may have been revoked while the log was read.
    if (this.#allowed(session, table.state)) session.send({ t: 'history', before, ...page });
    else this.#drop(session);
  }

  #viewerOf(session: Session, state: CampaignState, closing = false): Viewer {
    return { person: this.#personOf(session, state), isDm: session.isDm, session: closing || this.#options.table.closed ? 'closed' : 'open' };
  }

  /** `closing`: the fact that ends the session, whose view is already the one outside it. */
  #viewOf(session: Session, state: CampaignState, closing = false): View {
    const { table, playerPacks } = this.#options;
    const viewer = this.#viewerOf(session, state, closing);
    const ctx = { at: table.at, time: 0, derived: viewer.isDm ? this.#derived : this.#seen, playerPacks };
    // The DM's program reads the history from the log.
    return view(state, viewer, viewer.isDm ? ctx : { ...ctx, history: recentHistory(state, this.#recent.map((r) => r.fact), viewer, this.#options) });
  }

  /** Whether a session may see the campaign now: the DM, or a member's device still admitted. */
  #allowed(session: Session, state: CampaignState): boolean {
    return session.isDm || isMemberDevice(deviceOf(state, session.id), state);
  }

  #personOf(session: Session, state: CampaignState): PersonId {
    return deviceOf(state, session.id)?.person ?? this.#options.genesis.body.dm;
  }

  async #sendFull(session: Session): Promise<void> {
    await this.#options.table.read((state) => {
      if (!this.#allowed(session, state)) {
        this.#drop(session);
        return;
      }
      const full = this.#viewOf(session, state);
      session.last = full;
      session.send({ t: 'view', view: full, results: [] });
    });
  }

  #sendResults(session: Session, facts: readonly Fact[]): void {
    const results = this.#resultsFor(session, facts);
    if (results.length > 0) session.send({ t: 'patch', patch: { from: session.last?.at ?? null, to: session.last?.at ?? null, ops: [] }, results });
  }

  #resultsFor(session: Session, facts: readonly Fact[]): CommandResult[] {
    const viewer = { person: '', isDm: session.isDm, session: 'open' as const };
    return facts.flatMap((f) => {
      const result = resultFor(f, viewer);
      if (!f.command || !result) return [];
      const own = keyId(f.command.id.dev) === session.id ? [result] : [];
      // A decision on this device's pending command answers that command too.
      const decided = decidedKey(f.command);
      const mine = decided !== null && keyId(decided.slice(0, decided.lastIndexOf('/'))) === session.id;
      return mine ? [...own, { ...result, command: decided }] : own;
    });
  }

  /** Inside the table's queue: every session gets what changed for it. */
  #onFact(fact: Fact, state: CampaignState): void {
    this.#recent = lastOf([...this.#recent.filter((f) => f.fact.epoch === fact.epoch), { fact, length: lengthOf(fact) }]);
    try {
      this.#deriveFrom(state);
    } catch {
      // A sheet the engine cannot derive is left out of the views until it can.
    }
    let waitingChanged = false;
    for (const session of this.#sessions) {
      const entry = deviceOf(state, session.id);
      const allowed = this.#allowed(session, state);
      if (!allowed && (session.admitted || entry)) {
        this.#drop(session);
        waitingChanged ||= !session.admitted;
        continue;
      }
      if (!session.admitted) {
        if (!allowed) continue;
        session.admitted = true;
        this.#forgive();
        waitingChanged = true;
        session.send({ t: 'admitted' });
        this.#tellJoined(session, state);
      }
      const closing = fact.system?.type === 'epochEnd';
      this.#update(session, fact, state, closing);
      if (closing) {
        session.send({ t: 'closing', reason: 'closed' });
        void session.queue.finish();
      }
    }
    if (waitingChanged) this.#notify();
  }

  #update(session: Session, fact: Fact, state: CampaignState, closing: boolean): void {
    const next = this.#viewOf(session, state, closing);
    const results = this.#resultsFor(session, [fact]);
    const ops = session.last ? diffViews(session.last, next) : null;
    if (ops === null) session.send({ t: 'view', view: next, results });
    else if (ops.length > 0 || results.length > 0) session.send({ t: 'patch', patch: { from: session.last?.at ?? null, to: next.at, ops }, results });
    session.last = next;
  }

  #drop(session: Session): void {
    session.queue.drop();
    this.#forget(session);
  }

  #forget(session: Session): void {
    session.alive.stop();
    if (this.#sessions.delete(session) && !session.admitted) this.#abandoned(session.id);
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
