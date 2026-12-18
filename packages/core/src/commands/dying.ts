// Death saves and stabilizing.
import * as v from 'valibot';
import type { Roll } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import type { DerivedSheet } from '../rules/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { characterId, parseArgs } from './args.ts';
import { add, done, refuse } from './effects.ts';

const SAVES = 3;
const MAX_BONUS = 30;

const integer = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
/** `roll`: the number on the d20; `bonus`: what else is added to it (a die of Bless, an aura), without exhaustion. */
const rollSchema = v.strictObject({ character: characterId, roll: v.optional(integer(1, 20)), bonus: v.optional(integer(-MAX_BONUS, MAX_BONUS)) });

/** Why the character makes no death save, or null when it is at 0 hit points and not dead. */
const notDown = (c: Character, sheet: DerivedSheet): HandlerResult | null => {
  if (c.deathSaves.failures >= SAVES) return refuse('dead');
  return c.hp.damage < sheet.hitPoints.max ? refuse('notDying') : null;
};

type WithSheet = (state: CampaignState, id: string, run: (c: Character, sheet: DerivedSheet) => HandlerResult) => HandlerResult;
/** The effects of a death save whose d20 shows `natural`. */
type Save = (c: Character, sheet: DerivedSheet, natural: number, bonus: number) => HandlerResult;

export function dyingHandlers(withSheet: WithSheet, save: Save, limit: NonNullable<Handler['limit']>): Readonly<Record<string, Handler>> {
  const rollDeathSave: Handler['resolve'] = (state, args, dice) => {
    const a = parseArgs(rollSchema, args);
    return withSheet(state, a.character, (c, sheet) => {
      const refused = notDown(c, sheet);
      if (refused) return refused;
      if (c.deathSaves.successes >= SAVES) return refuse('notDying');
      const natural = a.roll ?? dice.roll(20);
      const rolls: Roll[] = a.roll === undefined ? [{ expr: '1d20', results: [natural], source: 'table' }] : [];
      return { ...save(c, sheet, natural, a.bonus ?? 0), rolls };
    });
  };

  /** Stable is three successes: the saves are over until damage starts them again. */
  const stabilize: Handler['resolve'] = (state, args) => {
    const a = parseArgs(v.strictObject({ character: characterId }), args);
    return withSheet(state, a.character, (c, sheet) => {
      const missing = SAVES - c.deathSaves.successes;
      return notDown(c, sheet) ?? (missing > 0 ? done(add(['characters', c.id, 'deathSaves', 'successes'], missing)) : done());
    });
  };

  return {
    rollDeathSave: { category: 'play', version: 1, resolve: rollDeathSave, limit },
    stabilize: { category: 'play', version: 1, resolve: stabilize, limit },
  };
}
