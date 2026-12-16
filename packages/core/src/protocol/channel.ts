// An encrypted, framed JSON channel over a connection, after the Noise handshake.
import { sha256 } from '../crypto/hash.ts';
import { DOMAINS, labelled } from '../crypto/domains.ts';
import { canonicalBytes } from '../encoding/json.ts';
import { utf8Decode } from '../encoding/utf8.ts';
import type { NoiseTransport } from '../noise/ik.ts';
import type { Connection } from '../ports/types.ts';
import { Assembler, split } from './frames.ts';

/** The four digits both ends of one handshake show. */
export function comparisonCode(handshakeHash: Uint8Array): string {
  const digest = sha256(labelled(DOMAINS.joinCode, handshakeHash));
  const value = new DataView(digest.buffer, digest.byteOffset, 4).getUint32(0);
  return String(value % 10_000).padStart(4, '0');
}

export class Channel {
  readonly #connection: Connection;
  readonly #noise: NoiseTransport;
  readonly #assembler: Assembler;
  #nextId = 0;

  constructor(connection: Connection, noise: NoiseTransport, maxIncoming: number) {
    this.#connection = connection;
    this.#noise = noise;
    this.#assembler = new Assembler(maxIncoming);
  }

  get remoteStatic(): Uint8Array {
    return this.#noise.remoteStatic;
  }

  get handshakeHash(): Uint8Array {
    return this.#noise.handshakeHash;
  }

  /**
   * The encrypted frames of `message`. Encrypting advances the Noise nonce, so frames must be sent in the order
   * they are made.
   */
  seal(message: unknown): Uint8Array[] {
    return split(this.#nextId++, canonicalBytes(message)).map((frame) => this.#noise.encrypt(frame));
  }

  async send(message: unknown): Promise<void> {
    for (const frame of this.seal(message)) await this.#connection.send(frame);
  }

  /** The next whole message, parsed but not validated; null once the connection is closed. Throws on tampering. */
  async receive(): Promise<unknown> {
    for (;;) {
      const bytes = await this.#connection.receive();
      if (bytes === null) return null;
      const whole = this.#assembler.push(this.#noise.decrypt(bytes));
      if (whole) return JSON.parse(utf8Decode(whole)) as unknown;
    }
  }

  close(): Promise<void> {
    return this.#connection.close();
  }
}
