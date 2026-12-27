// How a roll of the sheet is made, all things counted: what the character has gives advantage or disadvantage, and so do the
// conditions that always count. One that depends on where the character looks (Frightened) stays among the reminders.
import type { Character, RollSource, RulesPacks } from '@twentide/core';

export interface RollMark {
  /** `cancelled`: with both, whatever their number, one die is rolled. */
  readonly mode: 'advantage' | 'disadvantage' | 'cancelled'
  /** The entries that give each. */
  readonly advantage: readonly string[]
  readonly disadvantage: readonly string[]
}

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** The conditions that always count on `roll`. Initiative is a Dexterity check, so what hinders checks hinders it too. */
export function conditionRolls(conditions: Character['conditions'], roll: 'initiative' | 'skill', packs: Pick<RulesPacks, 'resolve' | 'incapacitates'>): RollSource[] {
  return Object.keys(conditions).flatMap((held): RollSource[] => {
    const id = packs.resolve(held) ?? held;
    const slug = slugOf(id);
    if (slug === 'poisoned') return [{ mode: 'disadvantage', source: id }];
    if (roll === 'skill') return [];
    if (slug === 'invisible') return [{ mode: 'advantage', source: id }];
    return packs.incapacitates(id) ? [{ mode: 'disadvantage', source: id }] : [];
  });
}

/** What `rolls` come to; null when nothing changes the roll. */
export function markOf(rolls: readonly RollSource[]): RollMark | null {
  const from = (mode: RollSource['mode']): string[] => [...new Set(rolls.filter((r) => r.mode === mode).map((r) => r.source))];
  const advantage = from('advantage');
  const disadvantage = from('disadvantage');
  if (advantage.length === 0 && disadvantage.length === 0) return null;
  return { mode: disadvantage.length === 0 ? 'advantage' : advantage.length === 0 ? 'disadvantage' : 'cancelled', advantage, disadvantage };
}

/** The mark of a skill. What hinders every check is said once above them, so by itself it marks none. */
export const skillMark = (rolls: readonly RollSource[], conditions: readonly RollSource[]): RollMark | null => (rolls.length === 0 ? null : markOf([...rolls, ...conditions]));
