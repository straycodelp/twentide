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
      const { fills: _fills, livesWith: _livesWith, casts: _casts, ...rest } = e;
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
  if (kind === 'reserve') {
    const { fills: _ours, ...rest } = data;
    return rest;
  }
  return data['requires'] === undefined ? data : { ...data, requires: toRequirement(data['requires'] as Condition) };
}

/** What our play reads of the counters that `effects` give to `entry`; `fills` tells the reserves filled in play. */
export const countersOf = (entry: string, effects: readonly Effect[], by: string, fills: (reserve: string) => boolean): CounterFacts[] =>
  effectsIn(effects).flatMap((e) => {
    if (e.type !== 'uses') return [];
    const inPlay = e.reserve === undefined ? e.fills === 'play' : fills(e.reserve);
    return [{ id: counterOf(entry, e.reserve), by, ...(inPlay && { fills: 'play' as const }), livesWith: e.livesWith, casts: e.casts }];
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
