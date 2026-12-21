// Experience points given to characters. The level they make due is gained with `gainLevel` or `gainLevels`.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import type { CampaignState } from '../state/types.ts';
import { experienceOf, MAX_EXPERIENCE } from '../rules/experience.ts';
import { integer } from './active.ts';
import { characterId, parseArgs } from './args.ts';
import { done, own, refuse } from './effects.ts';
import { experienceLimit, experienceLowest, experienceTo } from './experience-total.ts';

const MAX_TARGETS = 100;

/** What each character is given. */
export const awards = v.pipe(
  v.array(v.strictObject({ target: v.strictObject({ character: characterId }), amount: integer(1, MAX_EXPERIENCE) })),
  v.maxLength(MAX_TARGETS),
  v.check((list) => new Set(list.map((t) => t.target.character)).size === list.length, 'a character is named once'),
);
const gainSchema = v.strictObject({ targets: v.pipe(awards, v.minLength(1)) });

/** Each character's own amount; one that is unknown refuses all, naming it. */
export function awardEffects(state: CampaignState, list: v.InferOutput<typeof awards>): Effect[] | HandlerResult {
  const effects: Effect[] = [];
  for (const { target, amount } of list) {
    const c = own(state.characters, target.character);
    if (!c) return refuse('noCharacter', { character: target.character });
    effects.push(...experienceTo(c, Math.min(MAX_EXPERIENCE, experienceOf(c) + amount)));
  }
  return effects;
}

const gainExperience: Handler['resolve'] = (state, args) => {
  const effects = awardEffects(state, parseArgs(gainSchema, args).targets);
  return Array.isArray(effects) ? done(...effects) : effects;
};

export const experienceHandlers: Readonly<Record<string, Handler>> = {
  gainExperience: { category: 'acquire', version: 1, resolve: gainExperience, limit: experienceLimit, floor: experienceLowest },
};
