// Per-connection send queue: a slow connection never stalls the table; one too far behind is closed.
import type { Connection } from '@twentide/core';

export class SendQueue {
  readonly #connection: Connection;
  readonly #limit: number;
  readonly #onDrop: (queue: SendQueue) => void;
  #waiting: Uint8Array[] = [];
  #sending = false;
  #finishing = false;
  #dropped = false;

  /** `limit` is how many messages may wait behind the one being sent. */
  constructor(connection: Connection, limit: number, onDrop: (queue: SendQueue) => void) {
    this.#connection = connection;
    this.#limit = limit;
    this.#onDrop = onDrop;
  }

  push(message: Uint8Array): void {
    if (this.#dropped || this.#finishing) return;
    if (this.#sending && this.#waiting.length >= this.#limit) return this.drop();
    this.#waiting.push(message);
    void this.#pump();
  }

  /** Closes the connection once what is queued has gone out. */
  finish(): void {
    this.#finishing = true;
    void this.#pump();
  }

  /** Closes the connection now; what was waiting is not needed, since a resync sends a full view. */
  drop(): void {
    if (this.#dropped) return;
    this.#dropped = true;
    this.#waiting = [];
    this.#onDrop(this);
    // A connection that cannot even close is already gone.
    this.#connection.close().catch(() => {});
  }

  async #pump(): Promise<void> {
    if (this.#sending) return;
    this.#sending = true;
    try {
      let message = this.#waiting.shift();
      while (message && !this.#dropped) {
        await this.#connection.send(message);
        message = this.#waiting.shift();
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
