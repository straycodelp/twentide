import { describe, expect, it } from 'vitest';
import { Assembler, comparisonCode, FRAME_PAYLOAD, FrameError, MAX_ASSEMBLING, split } from '../src/index.ts';

const bytes = (length: number, fill = 7): Uint8Array => new Uint8Array(length).fill(fill);

describe('frames', () => {
  it('splits and joins messages of every size around the frame boundary', () => {
    for (const length of [0, 1, FRAME_PAYLOAD - 1, FRAME_PAYLOAD, FRAME_PAYLOAD + 1, 3 * FRAME_PAYLOAD + 5]) {
      const message = Uint8Array.from({ length }, (_, i) => i % 251);
      const frames = split(9, message);
      expect(frames).toHaveLength(Math.max(1, Math.ceil(length / FRAME_PAYLOAD)));
      const assembler = new Assembler(1 << 20);
      const out = frames.map((f) => assembler.push(f));
      expect(out.slice(0, -1).every((o) => o === null)).toBe(true);
      expect(out.at(-1)).toEqual(message);
    }
  });

  it('joins interleaved messages', () => {
    const a = split(1, bytes(2 * FRAME_PAYLOAD, 1));
    const b = split(2, bytes(2 * FRAME_PAYLOAD, 2));
    const assembler = new Assembler(1 << 20);
    expect(assembler.push(a[0]!)).toBeNull();
    expect(assembler.push(b[0]!)).toBeNull();
    expect(assembler.push(a[1]!)).toEqual(bytes(2 * FRAME_PAYLOAD, 1));
    expect(assembler.push(b[1]!)).toEqual(bytes(2 * FRAME_PAYLOAD, 2));
  });

  it('refuses a message over the limit before it is whole', () => {
    const frames = split(1, bytes(3 * FRAME_PAYLOAD));
    const assembler = new Assembler(2 * FRAME_PAYLOAD);
    assembler.push(frames[0]!);
    assembler.push(frames[1]!);
    expect(() => assembler.push(frames[2]!)).toThrow(FrameError);
  });

  it('refuses parts out of order, bad headers and too many messages at once', () => {
    const frames = split(1, bytes(3 * FRAME_PAYLOAD));
    expect(() => new Assembler(1 << 20).push(frames[1]!)).toThrow(FrameError);
    const skipping = new Assembler(1 << 20);
    skipping.push(frames[0]!);
    expect(() => skipping.push(frames[2]!)).toThrow(FrameError);
    expect(() => new Assembler(1 << 20).push(bytes(7))).toThrow(FrameError);
    const zeroParts = split(1, bytes(1));
    zeroParts[0]!.set([0, 0], 6);
    expect(() => new Assembler(1 << 20).push(zeroParts[0]!)).toThrow(FrameError);

    const crowded = new Assembler(1 << 20);
    for (let id = 0; id < MAX_ASSEMBLING; id++) crowded.push(split(id, bytes(2 * FRAME_PAYLOAD))[0]!);
    expect(() => crowded.push(split(99, bytes(2 * FRAME_PAYLOAD))[0]!)).toThrow(FrameError);
  });
});

describe('comparison code', () => {
  it('is four digits that depend on the handshake', () => {
    const a = comparisonCode(bytes(32, 1));
    const b = comparisonCode(bytes(32, 2));
    expect(a).toMatch(/^\d{4}$/);
    expect(b).toMatch(/^\d{4}$/);
    expect(a).not.toBe(b);
    expect(comparisonCode(bytes(32, 1))).toBe(a);
  });
});
