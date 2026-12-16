// Packs a client receives from its table.
import { fromBase64Url } from '../encoding/base64url.ts';
import { packHashOfBytes } from '../packs/file.ts';
import type { Storage } from '../ports/types.ts';
import { MAX_PACK_PARTS, PACK_PART, PACK_WINDOW, type TableMessage } from '../protocol/messages.ts';
import type { View } from '../views/types.ts';

export type PackStore = Pick<Storage, 'getPack' | 'putPack'>;

/** A pack being received. */
export interface PackTransfer {
  readonly hash: string
  readonly received: number
  /** Unknown until the first part arrives. */
  readonly parts: number | null
}

export type PackPart = Extract<TableMessage, { t: 'pack' }>;

/** The hashes of the packs a view pins. */
export const packsOf = (v: View): string[] => Object.values(v.kind === 'dm' ? v.state.campaign.packs : v.campaign.packs);

function join(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export class PackReceiver {
  readonly #store: PackStore;
  readonly #ask: (hash: string, from: number) => Promise<void>;
  readonly #changed: () => void;
  /** Packs known to be stored. */
  readonly #have = new Set<string>();
  /** Parts received so far; kept across reconnections, so a transfer resumes. */
  readonly #incoming = new Map<string, { parts: number, chunks: Uint8Array[] }>();
  /** Packs asked for on this connection, with the part the request started from. */
  readonly #asked = new Map<string, number>();
  readonly #failed = new Set<string>();

  constructor(store: PackStore, ask: (hash: string, from: number) => Promise<void>, changed: () => void) {
    this.#store = store;
    this.#ask = ask;
    this.#changed = changed;
  }

  get transfers(): readonly PackTransfer[] {
    const hashes = new Set([...this.#asked.keys(), ...this.#incoming.keys()]);
    return [...hashes].map((hash) => {
      const incoming = this.#incoming.get(hash);
      return { hash, received: incoming?.chunks.length ?? 0, parts: incoming?.parts ?? null };
    });
  }

  /** Packs the table could not give, or whose bytes did not match their hash. */
  get failed(): readonly string[] {
    return [...this.#failed];
  }

  /** A new connection: nothing is asked on it yet. */
  reset(): void {
    this.#asked.clear();
  }

  /** Asks for each pack the view pins that is not stored, from the part already received. */
  async askFor(view: View): Promise<void> {
    for (const hash of packsOf(view)) {
      if (this.#have.has(hash) || this.#asked.has(hash) || this.#failed.has(hash)) continue;
      if (await this.#store.getPack(hash)) {
        this.#have.add(hash);
        continue;
      }
      await this.#request(hash, this.#incoming.get(hash)?.chunks.length ?? 0);
    }
  }

  refused(hash: string, code: string): void {
    this.#asked.delete(hash);
    if (code === 'pack') {
      this.#incoming.delete(hash);
      this.#failed.add(hash);
    }
    this.#changed();
  }

  /** Keeps a part in order; the whole pack is stored only if its bytes match its hash. */
  async receive(message: PackPart): Promise<void> {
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
      if (transfer.chunks.length === from + PACK_WINDOW) await this.#request(hash, transfer.chunks.length);
      else this.#changed();
      return;
    }
    this.#incoming.delete(hash);
    this.#asked.delete(hash);
    const whole = join(transfer.chunks);
    if (packHashOfBytes(whole) === hash) {
      await this.#store.putPack(hash, whole);
      this.#have.add(hash);
    } else {
      this.#failed.add(hash);
    }
    this.#changed();
  }

  async #request(hash: string, from: number): Promise<void> {
    this.#asked.set(hash, from);
    this.#changed();
    await this.#ask(hash, from);
  }
}
