// What an effect, a feat or a feature asks for, as data, and the string the engine reads it from.
import * as v from 'valibot';
import { ability, contentId, idOf, integer, level, slug, strict, type Ability } from './vocabulary.ts';

export type Condition =
  | { readonly all: readonly Condition[] }
  | { readonly any: readonly Condition[] }
  | { readonly not: Condition }
  /** The level of the character. */
  | { readonly level: number }
  | { readonly classLevel: { readonly class: string; readonly level: number } }
  | { readonly ability: { readonly ability: Ability; readonly score: number } }
  | { readonly has: string }
  | { readonly flag: string };

const MAX_SCORE = 30;
const several = v.pipe(v.array(v.lazy(() => conditionSchema)), v.minLength(1));

export const conditionSchema: v.GenericSchema<Condition> = v.union(
  [
    strict({ all: several }),
    strict({ any: several }),
    strict({ not: v.lazy(() => conditionSchema) }),
    strict({ level }),
    strict({ classLevel: strict({ class: idOf('class'), level }) }),
    strict({ ability: strict({ ability, score: integer(1, MAX_SCORE) }) }),
    strict({ has: contentId }),
    strict({ flag: slug }),
  ],
  'not a condition',
);

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** The engine's requirement: `,` is "and", `||` is "or", `!` is "not". */
export function toRequirement(condition: Condition): string {
  if ('all' in condition) return condition.all.map(grouped).join(',');
  if ('any' in condition) return condition.any.map(grouped).join('||');
  if ('not' in condition) return `!${grouped(condition.not)}`;
  if ('level' in condition) return `[level:${condition.level}]`;
  if ('classLevel' in condition) return `[level:${slugOf(condition.classLevel.class)}:${condition.classLevel.level}]`;
  if ('ability' in condition) return `[${condition.ability.ability}:${condition.ability.score}]`;
  return 'has' in condition ? condition.has : condition.flag;
}

const grouped = (condition: Condition): string => ('all' in condition || 'any' in condition ? `(${toRequirement(condition)})` : toRequirement(condition));

/** Every condition inside `condition`, itself included. */
export function conditionsIn(condition: Condition): Condition[] {
  if ('all' in condition) return [condition, ...condition.all.flatMap(conditionsIn)];
  if ('any' in condition) return [condition, ...condition.any.flatMap(conditionsIn)];
  if ('not' in condition) return [condition, ...conditionsIn(condition.not)];
  return [condition];
}
