// Frames: a message larger than one Noise message is split into parts.
// Header: id (u32), part (u16), parts (u16), big-endian.
import { NOISE_MAX_MESSAGE } from '../noise/ik.ts';

const HEADER = 8;
const TAG = 16;
export const FRAME_PAYLOAD = NOISE_MAX_MESSAGE - TAG - HEADER;
export const MAX_ASSEMBLING = 4;
export const MAX_CLIENT_MESSAGE = 1024 * 1024;
export const MAX_TABLE_MESSAGE = 16 * 1024 * 1024;

export class FrameError extends Error {
  override readonly name = 'FrameError';
}

/** Splits `message` into frames under `id`. */
export function split(id: number, message: Uint8Array): Uint8Array[] {
  const parts = Math.max(1, Math.ceil(message.length / FRAME_PAYLOAD));
  if (parts > 0xffff) throw new FrameError('message too large');
  return Array.from({ length: parts }, (_, part) => {
    const body = message.subarray(part * FRAME_PAYLOAD, (part + 1) * FRAME_PAYLOAD);
    const frame = new Uint8Array(HEADER + body.length);
    const view = new DataView(frame.buffer);
    view.setUint32(0, id >>> 0);
    view.setUint16(4, part);
    view.setUint16(6, parts);
    frame.set(body, HEADER);
    return frame;
  });
}

interface Pending {
  readonly parts: number
  readonly chunks: Uint8Array[]
  size: number
}

/** Joins frames back into messages, within the limits of the sender's side. */
export class Assembler {
  readonly #maxMessage: number;
  readonly #pending = new Map<number, Pending>();

  constructor(maxMessage: number) {
    this.#maxMessage = maxMessage;
  }

  /** The whole message once its last frame arrives, otherwise null. Throws on a malformed or oversized message. */
  push(frame: Uint8Array): Uint8Array | null {
    if (frame.length < HEADER) throw new FrameError('short frame');
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const id = view.getUint32(0);
    const part = view.getUint16(4);
    const parts = view.getUint16(6);
    const body = frame.subarray(HEADER);
    if (parts === 0 || part >= parts) throw new FrameError('bad part');
    let pending = this.#pending.get(id);
    if (!pending) {
      if (part !== 0) throw new FrameError('frame out of order');
      if (this.#pending.size >= MAX_ASSEMBLING) throw new FrameError('too many messages at once');
      pending = { parts, chunks: [], size: 0 };
      this.#pending.set(id, pending);
    }
    if (pending.parts !== parts || pending.chunks.length !== part) throw new FrameError('frame out of order');
    pending.size += body.length;
    if (pending.size > this.#maxMessage) throw new FrameError('message too large');
    pending.chunks.push(body.slice());
    if (pending.chunks.length < parts) return null;
    this.#pending.delete(id);
    const out = new Uint8Array(pending.size);
    let at = 0;
    for (const chunk of pending.chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }
}
