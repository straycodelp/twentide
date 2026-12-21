// Experience points given to characters. The level they make due is gained with `gainLevel` or `gainLevels`.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler } from '../pipeline/types.ts';
import { experienceOf, MAX_EXPERIENCE } from '../rules/experience.ts';
import type { Character } from '../state/types.ts';
import { integer } from './active.ts';
import { characterId, parseArgs } from './args.ts';
import { add, done, own, put, refuse } from './effects.ts';

const MAX_TARGETS = 100;

const gainSchema = v.strictObject({
  targets: v.pipe(
    v.array(v.strictObject({ target: v.strictObject({ character: characterId }), amount: integer(1, MAX_EXPERIENCE) })),
    v.minLength(1),
    v.maxLength(MAX_TARGETS),
    v.check((list) => new Set(list.map((t) => t.target.character)).size === list.length, 'a character is named once'),
  ),
});

/**
 * The effect that brings the total to `next`. A stored total below that of the level is replaced, not added to: an
 * undo then cannot take away the points of the level and leave a later award out of sight.
 */
export function experienceTo(c: Character, next: number): Effect[] {
  const path = ['characters', c.id, 'experience'];
  const total = experienceOf(c);
  if (next === total) return [];
  return (c.experience ?? 0) === total ? [add(path, next - total)] : [put(path, next, c.experience)];
}

/** Each character's own amount, in one fact; one that is unknown refuses all, naming it. */
const gainExperience: Handler['resolve'] = (state, args) => {
  const a = parseArgs(gainSchema, args);
  const effects: Effect[] = [];
  for (const { target, amount } of a.targets) {
    const c = own(state.characters, target.character);
    if (!c) return refuse('noCharacter', { character: target.character });
    effects.push(...experienceTo(c, Math.min(MAX_EXPERIENCE, experienceOf(c) + amount)));
  }
  return done(...effects);
};

export const experienceHandlers: Readonly<Record<string, Handler>> = {
  gainExperience: { category: 'advance', version: 1, resolve: gainExperience },
};
