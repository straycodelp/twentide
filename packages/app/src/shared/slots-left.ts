// The spell slots a character has left, in one line: how many of how many, and the highest level among them.
import type { Character, DerivedSheet } from '@twentide/core';

export interface SlotsLeft {
  readonly left: number
  readonly total: number
  /** The highest level with a slot left; null when all are spent. */
  readonly highest: number | null
}

/** All levels and Pact Magic together; null for a character that has no slots. */
export function slotsLeft(slots: Character['slots'], sheet: Pick<DerivedSheet, 'spellSlots' | 'pactSlots'>): SlotsLeft | null {
  const rows = [
    ...sheet.spellSlots.map((total, i) => ({ level: i + 1, total, left: Math.max(0, total - (slots.used[String(i + 1)] ?? 0)) })),
    ...(sheet.pactSlots ? [{ level: sheet.pactSlots.level, total: sheet.pactSlots.count, left: Math.max(0, sheet.pactSlots.count - slots.pactUsed) }] : []),
  ];
  const total = rows.reduce((sum, r) => sum + r.total, 0);
  if (total === 0) return null;
  const ready = rows.filter((r) => r.left > 0).map((r) => r.level);
  return { left: rows.reduce((sum, r) => sum + r.left, 0), total, highest: ready.length === 0 ? null : Math.max(...ready) };
}
