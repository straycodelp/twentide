// The spell slots Arcane Recovery gives back: expended ones, of a combined level up to half the wizard's, none of level 6 or more.
import type { Character, DerivedSheet } from '@twentide/core';

const WIZARD: Readonly<Record<string, string>> = { 'srd52:feature/wizard-arcane-recovery': 'srd52:class/wizard' };
const HIGHEST = 5;

export interface Recovery {
  /** The combined level of the slots it can give back. */
  readonly budget: number
  /** The expended slots it may give back, by level. */
  readonly spent: readonly { readonly level: number, readonly count: number }[]
}

/** Null for a feature that gives no slots back. */
export function recoveryOf(character: Character, sheet: DerivedSheet, feature: string): Recovery | null {
  const cls = WIZARD[feature];
  if (cls === undefined) return null;
  const levels = character.classes.find((c) => c.class === cls)?.levels ?? 0;
  const spent = sheet.spellSlots.slice(0, HIGHEST).flatMap((total, i) => {
    const count = Math.min(total, character.slots.used[String(i + 1)] ?? 0);
    return count > 0 ? [{ level: i + 1, count }] : [];
  });
  return { budget: Math.ceil(levels / 2), spent };
}

/** The combined level of the slots chosen, by level. */
export const levelsOf = (chosen: Readonly<Record<number, number>>): number => Object.entries(chosen).reduce((sum, [level, n]) => sum + Number(level) * n, 0);
