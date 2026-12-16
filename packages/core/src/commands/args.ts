// Strict argument schemas: anything unexpected is `invalidArgs`. Values used as state keys are validated here.
import * as v from 'valibot';
import { ArgsError, type Args } from '../pipeline/types.ts';

export const MAX_NAME = 100;
export const MAX_TEXT = 20_000;

export const name = v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_NAME));
export const freeText = v.pipe(v.string(), v.maxLength(MAX_TEXT));
/** A key, base64url: a device, a person. */
export const key = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{8,100}$/));
export const characterId = v.pipe(v.string(), v.regex(/^chr_[A-Za-z0-9_-]{4,40}$/));
export const contentId = v.pipe(v.string(), v.maxLength(200));
export const abilityKey = v.picklist(['str', 'dex', 'con', 'int', 'wis', 'cha']);
export const score = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(30));
export const abilities = v.strictObject({ str: score, dex: score, con: score, int: score, wis: score, cha: score });

/** The arguments as `schema` types them; throws `ArgsError` when they do not fit. */
export function parseArgs<const S extends v.GenericSchema>(schema: S, args: Args): v.InferOutput<S> {
  const parsed = v.safeParse(schema, args);
  if (!parsed.success) throw new ArgsError(parsed.issues.map((i) => i.message).join('; '));
  return parsed.output;
}
