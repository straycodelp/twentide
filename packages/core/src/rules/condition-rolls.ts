// What the conditions of a character do to its rolls and to passive Perception. Only those that always count: one that
// depends on the scene (Frightened) is for the table to judge.
import type { ContentId, DerivedSheet, RollSource, RulesPacks } from './types.ts';

/** What advantage adds to a passive score and disadvantage takes from it. */
const PASSIVE_SHIFT = 5;

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** The conditions that always count on `roll`. Initiative is a Dexterity check, so what hinders checks hinders it too. */
export function conditionRolls(conditions: readonly ContentId[], roll: 'initiative' | 'skill', packs: Pick<RulesPacks, 'resolve' | 'incapacitates'>): RollSource[] {
  return conditions.flatMap((held): RollSource[] => {
    const id = packs.resolve(held) ?? held;
    const slug = slugOf(id);
    if (slug === 'poisoned') return [{ mode: 'disadvantage', source: id }];
    if (roll === 'skill') return [];
    if (slug === 'invisible') return [{ mode: 'advantage', source: id }];
    return packs.incapacitates(id) ? [{ mode: 'disadvantage', source: id }] : [];
  });
}

/** What the conditions take from passive Perception, beside the advantage the score already counts; null when nothing. */
export function passiveHindrance(sheet: Pick<DerivedSheet, 'skills'>, conditions: readonly ContentId[], packs: RulesPacks): { readonly value: number, readonly ref: ContentId } | null {
  const own = sheet.skills.find((s) => slugOf(s.id) === 'perception')?.rolls ?? [];
  const hindered = conditionRolls(conditions, 'skill', packs).find((r) => r.mode === 'disadvantage');
  // Several disadvantages count as one.
  return hindered === undefined || own.some((r) => r.mode === 'disadvantage') ? null : { value: -PASSIVE_SHIFT, ref: hindered.source };
}
