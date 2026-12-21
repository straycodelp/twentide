// Experience points given to characters. The level they make due is gained with `gainLevel` or `gainLevels`.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler } from '../pipeline/types.ts';
import { experienceOf, MAX_EXPERIENCE } from '../rules/experience.ts';
import { integer } from './active.ts';
import { characterId, parseArgs } from './args.ts';
import { done, own, refuse } from './effects.ts';
import { experienceLimit, experienceLowest, experienceTo } from './experience-total.ts';

const MAX_TARGETS = 100;

const gainSchema = v.strictObject({
  targets: v.pipe(
    v.array(v.strictObject({ target: v.strictObject({ character: characterId }), amount: integer(1, MAX_EXPERIENCE) })),
    v.minLength(1),
    v.maxLength(MAX_TARGETS),
    v.check((list) => new Set(list.map((t) => t.target.character)).size === list.length, 'a character is named once'),
  ),
});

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
  gainExperience: { category: 'advance', version: 1, resolve: gainExperience, limit: experienceLimit, floor: experienceLowest },
};
