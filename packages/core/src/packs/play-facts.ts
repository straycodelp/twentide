// What our play reads of an entry beside what the engine computes, the same from either format.
import * as v from 'valibot';
import { PackError } from './errors.ts';
import { integer, strict } from './v2/vocabulary.ts';

type Facts = Readonly<Record<string, unknown>>;

const MAX_MODES = 10;
const MAX_ROUNDS = 14_400;
const MAX_SPELLS = 100;

/** A counter an entry gives, by the id the engine names it with. */
export interface CounterFacts {
  readonly id: string;
  /** The pack that says it. */
  readonly by: string;
  readonly fills?: 'play' | undefined;
  readonly livesWith?: string | undefined;
  readonly casts?: readonly string[] | undefined;
  /** Dice for what a long rest gives back, when it is not all. */
  readonly regains?: string | undefined;
}

const modesSchema = v.strictObject({
  max: v.optional(integer(1, MAX_MODES)),
  duration: v.optional(v.nullable(strict({ rounds: integer(1, MAX_ROUNDS), at: v.picklist(['start', 'end']) }))),
  lasts: v.optional(v.picklist(['shortRest', 'longRest', 'removed'])),
  pays: v.optional(v.picklist(['always', 'start', 'change'])),
  freeChangeWith: v.optional(v.string()),
});
export type ModesData = v.InferOutput<typeof modesSchema>;
const castsSchema = v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(MAX_SPELLS));

const GRANTS = ['longRest', 'turnStart'] as const;

export interface PlayFacts {
  readonly modes?: (ModesData & { readonly by: string }) | undefined;
  readonly withSpell: boolean;
  readonly makes?: { readonly items: readonly string[]; readonly lasts?: 'shortRest' | 'longRest' | undefined; readonly slot?: number | undefined } | undefined;
  readonly inspiration?: (typeof GRANTS)[number] | undefined;
  readonly incapacitates: boolean;
  readonly counters: readonly CounterFacts[];
}

interface UsesLike {
  readonly type: string;
  readonly reserve?: string;
  readonly effects?: readonly UsesLike[];
}

/** The id the engine gives to the counter of a `uses` effect of `entry`. */
export const counterOf = (entry: string, reserve: string | undefined): string => (reserve === undefined ? `uses:${entry}` : `reserve:${reserve}`);

const countersIn = (entry: string, effects: readonly UsesLike[]): string[] =>
  effects.flatMap((e) => (e.type === 'when' ? countersIn(entry, e.effects ?? []) : e.type === 'uses' ? [counterOf(entry, e.reserve)] : []));

const read = <T>(where: string, schema: v.GenericSchema<unknown, T>, value: unknown): T => {
  const parsed = v.safeParse(schema, value);
  if (!parsed.success) throw new PackError('format', `${where}: ${parsed.issues[0].message}`);
  return parsed.output;
};

/**
 * The facts a format 1 pack keeps in `data`, which are of every counter the entry gives. `by` names the pack that gave a
 * key. Throws PackError on a malformed one.
 */
export function playOfData(id: string, kind: string, data: Facts, effects: readonly unknown[], by: (key: string) => string): PlayFacts {
  const bad = (message: string): PackError => new PackError('format', `${id}: ${message}`);
  const { modes, withSpell, fills, livesWith, casts } = data;
  if (withSpell !== undefined && withSpell !== true) throw bad('data.withSpell is true or absent');
  if (withSpell === true && modes !== undefined) throw bad('data.withSpell is for a feature with no modes');
  if (livesWith !== undefined && typeof livesWith !== 'string') throw bad('data.livesWith is an id');
  if (livesWith !== undefined && fills !== 'play') throw bad('data.livesWith is for a counter filled in play');
  const spells = casts === undefined ? undefined : read(`${id}: data.casts`, castsSchema, casts);
  const counters = fills === 'play' || spells ? [...new Set(countersIn(id, effects as readonly UsesLike[]))] : [];
  if (spells && counters.length === 0) throw bad('data.casts is for an entry that gives uses');
  return {
    ...(modes === undefined ? {} : { modes: { ...read(`${id}: data.modes`, modesSchema, modes), by: by('modes') } }),
    withSpell: withSpell === true,
    inspiration: GRANTS.find((g) => g === data['heroicInspiration']),
    incapacitates: kind === 'condition' && data['incapacitates'] === true,
    counters: counters.map((counter) => ({
      id: counter,
      by: by(livesWith === undefined ? 'casts' : 'livesWith'),
      ...(fills === 'play' && { fills }),
      ...(livesWith !== undefined && { livesWith }),
      ...(spells && { casts: spells }),
    })),
  };
}
