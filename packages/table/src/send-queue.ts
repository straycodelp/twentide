// Per-connection send queue: a slow connection never stalls the table; one too far behind is closed.
import type { Connection } from '@twentide/core';

export class SendQueue {
  readonly #connection: Connection;
  readonly #limit: number;
  readonly #maxBytes: number;
  readonly #onDrop: (queue: SendQueue) => void;
  #waiting: Uint8Array[] = [];
  #waitingBytes = 0;
  #sending = false;
  #finishing = false;
  #dropped = false;
  readonly #over: Promise<void>;
  #end: () => void = () => {};

  /** `limit` messages, and `maxBytes` bytes, may wait behind the one being sent. */
  constructor(connection: Connection, limit: number, onDrop: (queue: SendQueue) => void, maxBytes = Number.POSITIVE_INFINITY) {
    this.#connection = connection;
    this.#limit = limit;
    this.#onDrop = onDrop;
    this.#maxBytes = maxBytes;
    this.#over = new Promise((done) => {
      this.#end = done;
    });
  }

  push(message: Uint8Array): void {
    if (this.#dropped || this.#finishing) return;
    if (this.#sending && (this.#waiting.length >= this.#limit || this.#waitingBytes + message.length > this.#maxBytes)) return this.drop();
    this.#waiting.push(message);
    this.#waitingBytes += message.length;
    void this.#pump();
  }

  #next(): Uint8Array | undefined {
    const message = this.#waiting.shift();
    if (message) this.#waitingBytes -= message.length;
    return message;
  }

  /** Closes the connection once what is queued has gone out; resolves then. */
  finish(): Promise<void> {
    this.#finishing = true;
    void this.#pump();
    return this.#over;
  }

  /** Closes the connection now; what was waiting is not needed, since a resync sends a full view. */
  drop(): void {
    if (this.#dropped) return;
    this.#dropped = true;
    this.#waiting = [];
    this.#waitingBytes = 0;
    this.#onDrop(this);
    this.#end();
    // A connection that cannot even close is already gone.
    this.#connection.close().catch(() => {});
  }

  async #pump(): Promise<void> {
    if (this.#sending) return;
    this.#sending = true;
    try {
      let message = this.#next();
      while (message && !this.#dropped) {
        await this.#connection.send(message);
        message = this.#next();
      }
      if (this.#finishing) this.drop();
    } catch {
      // The other end is gone: it reconnects and asks again.
      this.drop();
    } finally {
      this.#sending = false;
    }
  }
}
