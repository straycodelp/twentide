// Paying with a spell slot: one of a level, or one of Pact Magic.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { DerivedSheet } from '../rules/types.ts';
import type { Character } from '../state/types.ts';
import { integer } from './active.ts';
import { add, own } from './effects.ts';

export const levelSlot = v.strictObject({ slot: integer(1, 9) });
export const pactSlot = v.strictObject({ pact: v.literal(true) });
export type SlotPaid = v.InferOutput<typeof levelSlot> | v.InferOutput<typeof pactSlot>;

/** The effect that spends the slot, with its level; null when none is left, or its level is under `least`. */
export function slotFor(c: Character, sheet: DerivedSheet, paid: SlotPaid, least: number): { readonly effect: Effect, readonly level: number } | null {
  if ('slot' in paid) {
    const used = own(c.slots.used, String(paid.slot)) ?? 0;
    if (paid.slot < least || used >= (sheet.spellSlots[paid.slot - 1] ?? 0)) return null;
    return { effect: add(['characters', c.id, 'slots', 'used', String(paid.slot)], 1), level: paid.slot };
  }
  const pact = sheet.pactSlots;
  if (!pact || pact.level < least || c.slots.pactUsed >= pact.count) return null;
  return { effect: add(['characters', c.id, 'slots', 'pactUsed'], 1), level: pact.level };
}
