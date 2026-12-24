// The bridge of the DM's screens when the campaign is on a server: the calls go over a WebSocket. When the
// connection is lost with a call unanswered, the same call is made again on the next one, under the same id.
import { MAX_CLIENT_MESSAGE, toBase64Url } from '@twentide/core';
import type { DeskBridge, DeskCall, DeskMessage, DeskSnapshot, PickedBackup, PickedPack } from '@twentide/server/bridge';

const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 10_000;
/** The server is heard every 15 seconds: past this the connection is dead, whatever the browser says. */
const SILENCE_MS = 40_000;
const STANDING_MS = 10_000;
const ID_BYTES = 16;
/** How many connections may be lost with the same call unanswered before it is given up: it may be what ends them. */
const MAX_SENDS = 5;
/** The codes of a connection closed over what it was sent: not a call, and too big. */
const NOT_TAKEN: ReadonlySet<number> = new Set([1008, 1009]);

/** `signedOut`: the session is over, and only signing in again helps. `notYours`: the account is not the DM of the campaign any more.
 * `crowdedOut`: as many campaigns of the account as may be open are in use; it is tried again until one is not. */
export type RemoteStatus = 'connecting' | 'online' | 'offline' | 'crowdedOut' | 'signedOut' | 'notYours';
/** Who this browser is to the campaign, as the service says. */
export type Standing = 'dm' | 'crowdedOut' | 'signedOut' | 'notYours';

/** What this needs of a browser's WebSocket. */
export type RemoteSocket = Pick<WebSocket, 'send' | 'close' | 'addEventListener'>;

/** The files of a campaign on a server, which do not go over the WebSocket. */
export interface RemoteFiles {
  /** Asks for a file of this device and has the server check it; null when the DM cancels. */
  pickPack(): Promise<PickedPack | null>
  pickBackup(): Promise<PickedBackup | null>
  /** Has the server make a backup, and saves it on this device. */
  saveBackup(): Promise<void>
}

export interface RemotePorts {
  readonly files: RemoteFiles
  /** Opens a connection to the campaign. */
  readonly connect: () => RemoteSocket
  /** Asked when a connection is refused, since the browser does not say why. */
  readonly standing: () => Promise<Standing>
  readonly retryMs?: number
  /** How long `standing` may take before the connection is tried again anyway. */
  readonly standingMs?: number
}

interface Unanswered {
  readonly text: string
  sends: number
  readonly done: (value: unknown) => void
  readonly fail: (error: Error) => void
}

const notHere = (): Promise<never> => Promise.reject(new Error('this belongs to the program on a PC'));

export class RemoteBridge implements DeskBridge {
  readonly #ports: RemotePorts;
  readonly #unanswered = new Map<string, Unanswered>();
  readonly #updates = new Set<(snapshot: DeskSnapshot) => void>();
  readonly #watchers = new Set<(status: RemoteStatus) => void>();
  #status: RemoteStatus = 'connecting';
  #latest: DeskSnapshot | null = null;
  #socket: RemoteSocket | null = null;
  #delay: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #silence: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(ports: RemotePorts) {
    this.#ports = ports;
    this.#delay = ports.retryMs ?? RETRY_MIN_MS;
    this.#connect();
  }

  get status(): RemoteStatus {
    return this.#status;
  }

  onStatus(listener: (status: RemoteStatus) => void): () => void {
    this.#watchers.add(listener);
    return () => this.#watchers.delete(listener);
  }

  /** Lets go of the connection for good. */
  stop(): void {
    this.#end('offline');
  }

  snapshot(): Promise<DeskSnapshot> {
    if (this.#latest) return Promise.resolve(this.#latest);
    return new Promise((done) => {
      const stop = this.onUpdate((snapshot) => {
        stop();
        done(snapshot);
      });
    });
  }

  onUpdate(listener: (snapshot: DeskSnapshot) => void): () => void {
    this.#updates.add(listener);
    return () => this.#updates.delete(listener);
  }

  submit(type: string, args: Readonly<Record<string, unknown>>): ReturnType<DeskBridge['submit']> {
    const { campaign = null, view = null, restored = null } = this.#latest ?? {};
    if (!campaign || !view) return Promise.reject(new Error('no campaign is open'));
    return this.#call('submit', type, args, campaign.id, view.at, restored);
  }

  refuse = (key: string): Promise<void> => this.#call('refuse', key);
  retry = (): Promise<void> => this.#call('retry');
  history = (): ReturnType<DeskBridge['history']> => this.#call('history');
  devices = (): ReturnType<DeskBridge['devices']> => this.#call('devices');
  removedMonsters = (): ReturnType<DeskBridge['removedMonsters']> => this.#call('removedMonsters');
  packs = (): ReturnType<DeskBridge['packs']> => this.#call('packs');
  pickPack = (): Promise<PickedPack | null> => this.#ports.files.pickPack();
  addPack = (id: string): Promise<void> => this.#call('addPack', id);
  removePack = (id: string): Promise<string | null> => this.#call('removePack', id);
  backupNow = (): Promise<boolean> => this.#ports.files.saveBackup().then(() => true);
  pickBackup = (): Promise<PickedBackup | null> => this.#ports.files.pickBackup();
  restoreBackup = (id: string): Promise<void> => this.#call('restoreBackup', id);
  /** Replaces the link that asks to join. */
  newInvitation = (): Promise<void> => this.#call('newInvitation');

  create = notHere;
  listenOn = notHere;
  trustNetwork = notHere;
  chooseBackupFolder = notHere;
  moveOut = notHere;
  openHere = notHere;
  setLocale = (): Promise<void> => Promise.resolve();
  onOpen = (): (() => void) => () => {};

  /** Refused while there is no connection: the DM would not see what the table made of it. */
  #call<T>(call: string, ...args: readonly unknown[]): Promise<T> {
    if (this.#status !== 'online') return Promise.reject(new Error('the server cannot be reached'));
    const id = toBase64Url(crypto.getRandomValues(new Uint8Array(ID_BYTES)));
    const text = JSON.stringify({ id, call, args } satisfies DeskCall);
    if (new TextEncoder().encode(text).length > MAX_CLIENT_MESSAGE) return Promise.reject(new Error('this is too big for the server'));
    return new Promise((done, fail) => {
      this.#unanswered.set(id, { text, sends: 1, done: (value) => done(value as T), fail });
      this.#socket?.send(text);
    });
  }

  #connect(): void {
    const socket = this.#ports.connect();
    this.#socket = socket;
    let opened = false;
    // One that never opens is given up too.
    this.#heard(socket);
    socket.addEventListener('open', () => {
      if (this.#socket !== socket) return;
      opened = true;
      this.#heard(socket);
      this.#sendAgain(socket);
    });
    socket.addEventListener('message', ({ data }) => {
      if (this.#socket !== socket) return;
      this.#heard(socket);
      this.#receive(JSON.parse(String(data)) as DeskMessage);
    });
    socket.addEventListener('close', ({ code }) => {
      if (this.#socket === socket && NOT_TAKEN.has(code)) this.#failAll('the server did not take this');
      void this.#lost(socket, opened);
    });
  }

  #sendAgain(socket: RemoteSocket): void {
    for (const [id, asked] of this.#unanswered) {
      if (asked.sends >= MAX_SENDS) {
        this.#unanswered.delete(id);
        asked.fail(new Error('the server did not answer'));
        continue;
      }
      asked.sends++;
      socket.send(asked.text);
    }
  }

  #failAll(reason: string): void {
    for (const { fail } of this.#unanswered.values()) fail(new Error(reason));
    this.#unanswered.clear();
  }

  #receive(message: DeskMessage): void {
    if (message.t === 'snapshot') {
      this.#latest = message.snapshot;
      this.#delay = this.#ports.retryMs ?? RETRY_MIN_MS;
      this.#tell('online');
      for (const listener of this.#updates) listener(message.snapshot);
    } else if (message.t !== 'alive') {
      const asked = this.#unanswered.get(message.id);
      this.#unanswered.delete(message.id);
      if (message.t === 'answer') asked?.done(message.value);
      else asked?.fail(new Error(message.error));
    }
  }

  #heard(socket: RemoteSocket): void {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => {
      socket.close();
      // The browser may take long to call it closed.
      void this.#lost(socket, true);
    }, SILENCE_MS);
  }

  async #lost(socket: RemoteSocket, opened: boolean): Promise<void> {
    if (this.#socket !== socket) return;
    this.#socket = null;
    clearTimeout(this.#silence);
    // Said until it is known again: each try would change what the DM reads.
    if (this.#status !== 'crowdedOut') this.#tell('offline');
    const standing = opened ? 'dm' : await this.#standing();
    if (this.#stopped) return;
    if (standing === 'signedOut' || standing === 'notYours') return this.#end(standing);
    this.#tell(standing === 'dm' ? 'offline' : standing);
    this.#timer = setTimeout(() => this.#connect(), this.#delay);
    this.#delay = Math.min(RETRY_MAX_MS, this.#delay * 2);
  }

  /** `dm` also when the server cannot be asked, or does not answer: it is tried again. */
  async #standing(): Promise<Standing> {
    let late: ReturnType<typeof setTimeout> | undefined;
    const given = new Promise<Standing>((done) => (late = setTimeout(() => done('dm'), this.#ports.standingMs ?? STANDING_MS)));
    try {
      return await Promise.race([this.#ports.standing(), given]);
    } catch {
      return 'dm';
    } finally {
      clearTimeout(late);
    }
  }

  #end(status: RemoteStatus): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#silence);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
    this.#failAll('the connection to the server is over');
    this.#tell(status);
  }

  #tell(status: RemoteStatus): void {
    if (status === this.#status) return;
    this.#status = status;
    for (const watcher of this.#watchers) watcher(status);
  }
}
