// A computed entry in the engine's format: requirements become its strings, and what is ours alone is taken off.
import type { EngineEntry } from '../engine.ts';
import { counterOf, type CounterFacts } from '../play-facts.ts';
import { toRequirement, type Condition } from './conditions.ts';
import { effectsIn, type Effect, type PlainEffect } from './effects.ts';
import { isComputed, type ContentEntry } from './schema.ts';

type Facts = Readonly<Record<string, unknown>>;

/** When the points of a reserve come back, by its id; null when no loaded pack has it. */
export type ReserveRecharge = (reserve: string) => 'short' | 'long' | null;

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);

type Term = Extract<PlainEffect, { type: 'uses' }>['term'];
const termOf = (term: Term): unknown => (typeof term === 'object' && 'classLevel' in term ? { classLevel: slugOf(term.classLevel) } : term);

function effectOf(e: Effect, recharge: ReserveRecharge): unknown[] {
  switch (e.type) {
    case 'when': {
      const effects = e.effects.flatMap((inner) => effectOf(inner, recharge));
      return effects.length === 0 ? [] : [{ ...e, requires: toRequirement(e.requires), effects }];
    }
    case 'featureValue':
      return [{ ...e, term: termOf(e.term) }];
    case 'uses': {
      const { fills: _fills, livesWith: _livesWith, casts: _casts, regains: _regains, ...rest } = e;
      const back = e.reserve === undefined ? e.recharge : recharge(e.reserve);
      // A reserve of a pack that is gone gives no points; the rest of the entry stays.
      return back === null || back === undefined ? [] : [{ ...rest, term: termOf(e.term), recharge: back }];
    }
    default:
      return [e];
  }
}

export const toEngineEffects = (effects: readonly Effect[], recharge: ReserveRecharge): unknown[] => effects.flatMap((e) => effectOf(e, recharge));

/** The facts of an entry, or of what extends one, as the engine reads them. */
export function toEngineData(kind: string, data: Facts): Facts {
  if (kind === 'condition') {
    const { incapacitates: _ours, ...rest } = data;
    return rest;
  }
  if (kind === 'spell') {
    const { attacksAtSlotLevel: _bySlot, attacksAtCharacterLevel: _byLevel, hitsAtSlotLevel: _hits, ...rest } = data;
    return rest;
  }
  if (kind === 'reserve') {
    const { fills: _fills, livesWith: _livesWith, ...rest } = data;
    return rest;
  }
  return data['requires'] === undefined ? data : { ...data, requires: toRequirement(data['requires'] as Condition) };
}

/** What our play reads of the counters that `effects` give to `entry`; `factsOf` gives the data of a reserve. */
export const countersOf = (entry: string, effects: readonly Effect[], by: string, factsOf: (reserve: string) => Facts | undefined): CounterFacts[] =>
  effectsIn(effects).flatMap((e) => {
    if (e.type !== 'uses') return [];
    const { fills, livesWith } = (e.reserve === undefined ? e : (factsOf(e.reserve) ?? {})) as Pick<typeof e, 'fills' | 'livesWith'>;
    return [{ id: counterOf(entry, e.reserve), by, ...(fills === 'play' && { fills }), livesWith, casts: e.casts, regains: e.regains }];
  });

/** The engine's entry, or null for one it has nothing to compute of: only text, or a monster. */
export function toEngineEntry(id: string, entry: ContentEntry, recharge: ReserveRecharge): EngineEntry | null {
  if (entry.kind === 'monster' || !isComputed(entry)) return null;
  return {
    id,
    kind: entry.kind,
    ...(entry.parent === undefined ? {} : { parent: entry.parent }),
    effects: toEngineEffects(entry.effects ?? [], recharge),
    data: toEngineData(entry.kind, entry.data ?? {}),
  };
}
