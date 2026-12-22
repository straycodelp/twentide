// The bridge of the DM's screens when the campaign is on a server: the calls go over a WebSocket. When the
// connection is lost with a call unanswered, the same call is made again on the next one, under the same id.
import { toBase64Url } from '@twentide/core';
import type { DeskBridge, DeskCall, DeskMessage, DeskSnapshot } from '@twentide/server/bridge';

const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 10_000;
/** The server is heard every 15 seconds: past this the connection is dead, whatever the browser says. */
const SILENCE_MS = 40_000;
const ID_BYTES = 16;

/** `signedOut`: the session is over, and only signing in again helps. */
export type RemoteStatus = 'connecting' | 'online' | 'offline' | 'signedOut';

/** What this needs of a browser's WebSocket. */
export type RemoteSocket = Pick<WebSocket, 'send' | 'close' | 'addEventListener'>;

export interface RemotePorts {
  /** Opens a connection to the campaign. */
  readonly connect: () => RemoteSocket
  /** Whether this browser is still signed in; asked when a connection is refused, since the browser does not say why. */
  readonly signedIn: () => Promise<boolean>
  readonly retryMs?: number
}

interface Unanswered {
  readonly call: DeskCall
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
    const { campaign = null, view = null } = this.#latest ?? {};
    if (!campaign || !view) return Promise.reject(new Error('no campaign is open'));
    return this.#call('submit', type, args, campaign.id, view.at);
  }

  refuse = (key: string): Promise<void> => this.#call('refuse', key);
  retry = (): Promise<void> => this.#call('retry');
  history = (): ReturnType<DeskBridge['history']> => this.#call('history');
  removedMonsters = (): ReturnType<DeskBridge['removedMonsters']> => this.#call('removedMonsters');
  packs = (): ReturnType<DeskBridge['packs']> => this.#call('packs');
  pickPack = (): ReturnType<DeskBridge['pickPack']> => this.#call('pickPack');
  addPack = (): Promise<void> => this.#call('addPack');
  removePack = (id: string): Promise<string | null> => this.#call('removePack', id);
  backupNow = (): Promise<boolean> => this.#call('backupNow');
  pickBackup = (): ReturnType<DeskBridge['pickBackup']> => this.#call('pickBackup');
  restoreBackup = (): Promise<void> => this.#call('restoreBackup');
  /** Replaces the link that asks to join. */
  newInvitation = (): Promise<void> => this.#call('newInvitation');

  create = notHere;
  listenOn = notHere;
  trustNetwork = notHere;
  chooseBackupFolder = notHere;
  setLocale = (): Promise<void> => Promise.resolve();
  onOpen = (): (() => void) => () => {};

  /** Refused while there is no connection: the DM would not see what the table made of it. */
  #call<T>(call: string, ...args: readonly unknown[]): Promise<T> {
    if (this.#status !== 'online') return Promise.reject(new Error('the server cannot be reached'));
    const id = toBase64Url(crypto.getRandomValues(new Uint8Array(ID_BYTES)));
    return new Promise((done, fail) => {
      const asked: DeskCall = { id, call, args };
      this.#unanswered.set(id, { call: asked, done: (value) => done(value as T), fail });
      this.#socket?.send(JSON.stringify(asked));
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
      for (const { call } of this.#unanswered.values()) socket.send(JSON.stringify(call));
    });
    socket.addEventListener('message', ({ data }) => {
      if (this.#socket !== socket) return;
      this.#heard(socket);
      this.#receive(JSON.parse(String(data)) as DeskMessage);
    });
    socket.addEventListener('close', () => void this.#lost(socket, opened));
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
    this.#tell('offline');
    // Not known when the server cannot be asked either: it is tried again.
    const signedIn = opened || (await this.#ports.signedIn().catch(() => true));
    if (this.#stopped) return;
    if (!signedIn) return this.#end('signedOut');
    this.#timer = setTimeout(() => this.#connect(), this.#delay);
    this.#delay = Math.min(RETRY_MAX_MS, this.#delay * 2);
  }

  #end(status: RemoteStatus): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#silence);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
    for (const { fail } of this.#unanswered.values()) fail(new Error('the connection to the server is over'));
    this.#unanswered.clear();
    this.#tell(status);
  }

  #tell(status: RemoteStatus): void {
    if (status === this.#status) return;
    this.#status = status;
    for (const watcher of this.#watchers) watcher(status);
  }
}
