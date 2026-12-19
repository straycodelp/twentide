// The words and the small shapes the content format shares.
import * as v from 'valibot';
import { DAMAGE_TYPES } from '../../state/types.ts';
import { kindOf } from '../schema.ts';

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];
export const ability = v.picklist(ABILITIES);
export const damageType = v.picklist(DAMAGE_TYPES);
export const size = v.picklist(['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']);
export const rest = v.picklist(['short', 'long']);

/** `pack:kind/slug`, with no hyphen in the pack: the engine's ids allow none. */
const CONTENT_ID = /^[a-z0-9]+:[a-z]+\/[a-z0-9]+(-+[a-z0-9]+)*$/;
export const isContentId = (value: string): boolean => CONTENT_ID.test(value);
export const contentId = v.pipe(v.string(), v.regex(CONTENT_ID, 'not a content id (`pack:kind/slug`)'));

/** The id of an entry of one of `kinds`. */
export const idOf = (...kinds: readonly string[]) =>
  v.pipe(
    contentId,
    v.check((id) => kinds.includes(kindOf(id)), `not the id of a ${kinds.join(' or ')}`),
  );

const SLUG = /^[a-z0-9]+(-+[a-z0-9]+)*$/;
export const slug = v.pipe(v.string(), v.regex(SLUG, 'not a slug'));

const PROFICIENCY = /^(skill|save|weapon|armor|tool):[a-z0-9]+(-+[a-z0-9]+)*$/;
export const isProficiency = (value: string): boolean => PROFICIENCY.test(value);
/** `category:target`, as an entry of kind `proficiency` says it. */
export const proficiency = v.pipe(v.string(), v.regex(PROFICIENCY, 'not a proficiency (`skill:stealth`)'));

const DICE = /^\d+(d\d+)?([+-]\d+)?$/;
export const dice = v.pipe(v.string(), v.regex(DICE, 'not dice (`2d6+3`)'));

export const integer = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
export const level = integer(1, 20);
export const words = v.pipe(v.string(), v.minLength(1));

/** An object with these fields and no other. valibot takes a list for an object with no required field: this does not. */
export const strict = <T extends v.ObjectEntries>(fields: T) =>
  v.pipe(
    v.custom<v.InferInput<v.StrictObjectSchema<T, undefined>>>(
      (input) => typeof input === 'object' && input !== null && !Array.isArray(input),
      'expected an object',
    ),
    v.strictObject(fields),
  );
