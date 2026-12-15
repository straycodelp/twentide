// Deduplication ranges.
import type { DedupMark } from './types.ts';

/** Beyond this many ranges the oldest holes are folded into recorded ones. */
export const MAX_DEDUP_RANGES = 1000;

export function isRecorded(mark: DedupMark, n: number): boolean {
  return mark.some(([from, to]) => n >= from && n <= to);
}

/** A new mark with `n` recorded; `mark` itself when it already was. */
export function addCounter(mark: DedupMark, n: number): DedupMark {
  if (isRecorded(mark, n)) return mark;
  const out: [number, number][] = [];
  for (const [from, to] of [...mark, [n, n] as const].toSorted((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  while (out.length > MAX_DEDUP_RANGES) {
    const [first, second] = out as [[number, number], [number, number]];
    out.splice(0, 2, [first[0], second[1]]);
  }
  return out;
}
