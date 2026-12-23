// The DM's screens in a browser: the calls of bridge.ts over a WebSocket, whose owner the service has checked.
import { WebSocket, type RawData } from 'ws';
import type { LogPoint } from '@twentide/core';
import { deskCalls, type Answer } from '../bridge-calls.ts';
import type { DeskCall, DeskMessage, DeskSnapshot } from '../bridge.ts';
import type { Desk } from '../desk.ts';
import type { Recorded } from './messages.ts';
import { withoutPaths } from './without-paths.ts';

/** What the browser is told: the end of the outbox, and no path of the server. */
export function forBrowser({ failure, outbox, ...snapshot }: DeskSnapshot): DeskSnapshot {
  const { detail = '', folder = null } = failure ?? {};
  return {
    ...snapshot,
    failure: failure && { detail: withoutPaths(detail, folder ?? ''), folder: null },
    outbox: outbox.slice(-OUTBOX_TOLD),
  };
}

/** How often each side hears of the other when nothing happens. */
const ALIVE_MS = 15_000;
/** The commands of the outbox a browser is told: it waits for the outcome of the last ones only. */
export const OUTBOX_TOLD = 100;
/** How many calls that change something are remembered, in case the browser did not hear the answer. */
const REMEMBERED = 200;
const ID = /^[\w-]{22}$/;

/** What cannot be done twice without harm. A command is not here: the desk knows it by its id. */
const ONCE: ReadonlySet<string> = new Set(['newInvitation', 'refuse', 'retry', 'addPack', 'removePack', 'restoreBackup']);
/** Their files come and go over HTTP. */
const NOT_HERE: ReadonlySet<string> = new Set(['pickPack', 'pickBackup', 'backupNow']);

interface Peer {
  readonly socket: WebSocket
  /** The connection, as the service names it. */
  readonly by: string
  /** It answered since it was last asked. */
  heard: boolean
  /** A snapshot is on its way out. */
  sending: boolean
  /** Something changed since that snapshot. */
  stale: boolean
}

function readCall(data: RawData, isBinary: boolean): DeskCall | null {
  if (isBinary) return null;
  try {
    const { id, call, args } = JSON.parse(String(data)) as Record<string, unknown>;
    return typeof id === 'string' && ID.test(id) && typeof call === 'string' && Array.isArray(args) ? { id, call, args: args as unknown[] } : null;
  } catch {
    return null;
  }
}

const isPoint = (value: unknown): value is LogPoint => {
  const { epoch, seq } = (value ?? {}) as Partial<Record<string, unknown>>;
  return typeof epoch === 'string' && Number.isSafeInteger(seq);
};

export interface ChannelOptions {
  /** The folder of the campaign, which errors must not name. */
  readonly folder: string
  /** A change that is recorded was made, asked for on the connection `by`. */
  readonly done: (by: string, action: Recorded) => void
  readonly aliveMs?: number
}

export class DmChannel {
  readonly #desk: Desk;
  readonly #options: ChannelOptions;
  readonly #calls: Readonly<Record<string, Answer>>;
  readonly #peers = new Set<Peer>();
  /** The changes the desk itself makes once for each id, also after this process ended. */
  readonly #changes: Readonly<Record<string, (id: string, args: readonly unknown[], by: string) => Promise<unknown>>>;
  readonly #answered = new Map<string, Promise<unknown>>();
  readonly #timer: ReturnType<typeof setInterval>;
  #queued = false;

  constructor(desk: Desk, options: ChannelOptions) {
    this.#desk = desk;
    this.#options = options;
    const recorded = (action: Recorded, change: (id: string, arg: unknown) => Promise<unknown>) => async (id: string, [arg]: readonly unknown[], by: string): Promise<unknown> => {
      const refusal = await change(id, arg);
      // Only removing a pack gives a value: what still needs it, and it stays.
      if (refusal === undefined || refusal === null) options.done(by, action);
      return refusal;
    };
    this.#calls = deskCalls(desk);
    this.#changes = {
      newInvitation: recorded('newInvitation', (id) => desk.newInvitation(id)),
      addPack: recorded('addPack', (id, picked) => desk.addPack(picked, id)),
      removePack: recorded('removePack', (id, pack) => desk.removePack(pack, id)),
      restoreBackup: recorded('restoreBackup', (id, picked) => desk.restoreBackup(picked, id)),
    };
    this.#timer = setInterval(() => this.#checkAlive(), options.aliveMs ?? ALIVE_MS);
  }

  /** `by`: the connection, as the service names it. */
  accept(socket: WebSocket, by: string): void {
    const peer: Peer = { socket, by, heard: true, sending: false, stale: false };
    this.#peers.add(peer);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => this.#peers.delete(peer));
    socket.on('pong', () => (peer.heard = true));
    socket.on('message', (data, isBinary) => {
      const call = readCall(data, isBinary);
      if (call) void this.#answer(peer, call);
      else socket.close(1008, 'not a call');
    });
    this.#push(peer);
  }

  /** The snapshot changed. What changes together is told once. */
  changed(): void {
    if (this.#queued || this.#peers.size === 0) return;
    this.#queued = true;
    setImmediate(() => {
      this.#queued = false;
      for (const peer of this.#peers) this.#push(peer);
    });
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  async #answer(peer: Peer, { id, call, args }: DeskCall): Promise<void> {
    let message: DeskMessage;
    try {
      message = { t: 'answer', id, value: (await this.#run(id, call, args, peer.by)) ?? null };
    } catch (error) {
      // Only a name of ours is written: the others are whatever was sent.
      console.error(`the DM's "${this.#knows(call) ? call : 'unknown'}" failed:`, error);
      message = { t: 'failed', id, error: withoutPaths(error instanceof Error ? error.message : String(error), this.#options.folder) };
    }
    this.#send(peer, message);
  }

  #knows(call: string): boolean {
    return call === 'submit' || Object.hasOwn(this.#changes, call) || (Object.hasOwn(this.#calls, call) && !NOT_HERE.has(call));
  }

  #run(id: string, call: string, args: readonly unknown[], by: string): Promise<unknown> {
    if (call === 'submit') return this.#submit(id, args);
    const change = Object.hasOwn(this.#changes, call) ? this.#changes[call] : undefined;
    const plain = Object.hasOwn(this.#calls, call) && !NOT_HERE.has(call) ? this.#calls[call] : undefined;
    const answer = change ? () => change(id, args, by) : plain && (() => plain(...args));
    if (!answer) return Promise.reject(new Error('no such call'));
    const known = this.#answered.get(id);
    if (known) return known;
    const running = (async () => answer())();
    if (ONCE.has(call)) {
      this.#answered.set(id, running);
      const [oldest] = this.#answered.keys();
      if (this.#answered.size > REMEMBERED && oldest !== undefined) this.#answered.delete(oldest);
    }
    return running;
  }

  /** The id of the call is the command's own, so asking again gives no second command. */
  #submit(nonce: string, [type, args, campaign, base, restored]: readonly unknown[]): Promise<unknown> {
    if (typeof campaign !== 'string' || !isPoint(base) || !(restored === null || typeof restored === 'string')) return Promise.reject(new Error('a command says what the screens showed'));
    return this.#desk.submit(type, args, { nonce, campaign, base: { epoch: base.epoch, seq: base.seq }, restored });
  }

  /** Tells the snapshot of now, or, while one is going out, the one there will be then: a slow line gets fewer. */
  #push(peer: Peer): void {
    if (peer.sending) {
      peer.stale = true;
      return;
    }
    peer.sending = true;
    peer.stale = false;
    this.#send(peer, { t: 'snapshot', snapshot: forBrowser(this.#desk.snapshot()) }, () => {
      peer.sending = false;
      if (peer.stale) this.#push(peer);
    });
  }

  #send(peer: Peer, message: DeskMessage, sent: () => void = () => {}): void {
    if (peer.socket.readyState === WebSocket.OPEN) peer.socket.send(JSON.stringify(message), (error) => (error ? peer.socket.terminate() : sent()));
  }

  #checkAlive(): void {
    for (const peer of this.#peers) {
      if (!peer.heard) {
        peer.socket.terminate();
        continue;
      }
      peer.heard = false;
      peer.socket.ping();
      // The page is not told of pings.
      this.#send(peer, { t: 'alive' });
    }
  }
}
