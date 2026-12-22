// A magic weapon or armor whose wearer is not attuned to it: a plain one, without its magic.
import type { PackIndex } from 'srd-rules-engine';
import type { RulesItem } from './types.ts';

type IndexEntry = PackIndex extends ReadonlyMap<string, infer E> ? E : never;

/** The entry without what attunement gives; its weapon or armor stays. */
function plain(entry: IndexEntry): IndexEntry {
  const { attunement: _attunement, enhancement: _enhancement, rarity: _rarity, ...data } = entry.data;
  return { ...entry, data, effects: [] };
}

/**
 * The index as it counts for who wears `items`: a weapon or an armor that asks for attunement and has none is a plain
 * one. With another copy attuned the entry keeps its magic, and the copy without attunement is left out.
 */
export function withUnattuned(index: PackIndex, items: readonly RulesItem[], resolve: (id: string) => string | null): PackIndex {
  const worn = items.filter((i) => i.equipped).map((i) => ({ id: resolve(i.item), attuned: i.attuned }));
  const attuned = new Set(worn.flatMap((i) => (i.attuned ? [i.id] : [])));
  const changed = worn.flatMap(({ id }) => {
    const entry = id === null || attuned.has(id) ? undefined : index.get(id);
    const { attunement, weapon, armor } = entry?.data ?? {};
    return id !== null && entry && attunement === true && (weapon !== undefined || armor !== undefined) ? [[id, plain(entry)] as const] : [];
  });
  return changed.length === 0 ? index : new Map([...index, ...changed]);
}
