// How the charges of each item come back.
import type { Effect, PackIndex } from 'srd-rules-engine';
import type { LoadedEntry } from '../packs/engine.ts';
import type { ChargesFacts, ContentId } from './types.ts';

const usesIn = (effects: readonly Effect[]): Extract<Effect, { type: 'uses' }>[] =>
  effects.flatMap((e) => (e.type === 'when' ? usesIn(e.effects) : e.type === 'uses' && e.reserve === undefined ? [e] : []));

/** The items with a counter of their own; one filled in play is the character's. The last `uses` says when, as on the sheet. */
export function indexCharges(entries: readonly LoadedEntry[], index: PackIndex): ReadonlyMap<ContentId, ChargesFacts> {
  return new Map(
    entries.flatMap(({ id, kind, play }): [ContentId, ChargesFacts][] => {
      if (kind !== 'item') return [];
      const own = play.counters.filter((c) => c.id === `uses:${id}`);
      const uses = usesIn(index.get(id)?.effects ?? []);
      const last = uses.at(-1);
      if (last === undefined || own.some((c) => c.fills === 'play')) return [];
      const shortRegain = uses.findLast((e) => e.shortRegain !== undefined)?.shortRegain;
      return [[id, { recovery: last.recharge, ...(shortRegain !== undefined && { shortRegain }), regains: own.findLast((c) => c.regains !== undefined)?.regains ?? null }]];
    }),
  );
}
