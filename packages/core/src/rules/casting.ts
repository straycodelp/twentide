// What entries say about casting: the spells their counters cast, and which are used in the casting of a spell
// (Metamagic).
import type { LoadedEntry, Skipped } from '../packs/engine.ts';
import type { ContentId } from './types.ts';

export interface CastingIndex {
  /** The spells a counter casts, by the counter's id. */
  readonly casts: ReadonlyMap<string, readonly ContentId[]>;
  readonly withSpell: ReadonlySet<ContentId>;
  readonly skipped: readonly Skipped[];
}

/** `spellOf` is the live id of a spell, or null: one that no pack has is skipped and listed. */
export function indexCasting(entries: readonly LoadedEntry[], spellOf: (id: string) => ContentId | null): CastingIndex {
  const casts = new Map<string, readonly ContentId[]>();
  const skipped: Skipped[] = [];
  for (const { id, play } of entries) {
    for (const counter of play.counters) {
      if (counter.casts === undefined) continue;
      const spells = counter.casts.flatMap((named) => spellOf(named) ?? []);
      const missing = counter.casts.filter((named) => spellOf(named) === null);
      skipped.push(...missing.map((what): Skipped => ({ pack: counter.by, entry: id, problem: 'missing', what })));
      if (spells.length > 0) casts.set(counter.id, [...new Set([...(casts.get(counter.id) ?? []), ...spells])]);
    }
  }
  return { casts, withSpell: new Set(entries.flatMap((e) => (e.play.withSpell ? [e.id] : []))), skipped };
}
