// What a rest gives back to a character, to say before it is taken; the table is what gives it.
import { usesLeft, type Character, type DerivedSheet, type ResourceSheet } from '@twentide/core';

export type Gain =
  | { readonly what: 'hp' | 'exhaustion', readonly from: number, readonly to: number }
  | { readonly what: 'slots' | 'pact', readonly level: number, readonly count: number }
  | { readonly what: 'hitDice', readonly die: string, readonly count: number }
  /** `count` is null for what comes back by a die. */
  | { readonly what: 'resource', readonly resource: ResourceSheet, readonly count: number | null };

function resourceGain(character: Character, resource: ResourceSheet, rest: 'shortRest' | 'longRest'): Gain[] {
  // One filled in play starts empty again: nothing comes back.
  if (resource.fills === 'play') return [];
  const spent = resource.max - usesLeft(character, resource);
  if (spent <= 0) return [];
  if (rest === 'longRest') return [{ what: 'resource', resource, count: resource.regains === undefined ? spent : null }];
  const count = resource.recovery === 'short' ? spent : Math.min(spent, resource.shortRegain ?? 0);
  return count > 0 ? [{ what: 'resource', resource, count }] : [];
}

export function restGains(character: Character, sheet: DerivedSheet, rest: 'shortRest' | 'longRest'): Gain[] {
  const long = rest === 'longRest';
  const max = sheet.hitPoints.max + character.hp.bonusMax;
  const hp = Math.max(0, max - character.hp.damage);
  const levels = long || sheet.shortRestSlots === 'all' ? sheet.spellSlots.map((_, i) => i + 1) : [];
  const slots = levels.flatMap((level): Gain[] => {
    const count = Math.min(sheet.spellSlots[level - 1] ?? 0, character.slots.used[String(level)] ?? 0);
    return count > 0 ? [{ what: 'slots', level, count }] : [];
  });
  const pact = Math.min(sheet.pactSlots?.count ?? 0, character.slots.pactUsed);
  const dice = Object.entries(sheet.hitPoints.hitDice).flatMap(([die, total]): Gain[] => {
    const count = Math.min(total, character.hitDice.used[die] ?? 0);
    return count > 0 ? [{ what: 'hitDice', die, count }] : [];
  });
  return [
    ...(long && hp < max ? [{ what: 'hp', from: hp, to: max } as const] : []),
    ...slots,
    ...(sheet.pactSlots && pact > 0 ? [{ what: 'pact', level: sheet.pactSlots.level, count: pact } as const] : []),
    ...(long ? dice : []),
    ...sheet.resources.flatMap((r) => resourceGain(character, r, rest)),
    ...(long && character.exhaustion > 0 ? [{ what: 'exhaustion', from: character.exhaustion, to: character.exhaustion - 1 } as const] : []),
  ];
}
