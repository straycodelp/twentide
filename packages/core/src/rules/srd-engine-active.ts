// What in effect on a character adds its own effects to the sheet: an entry the character already holds counts there once,
// and one put on them by somebody else gives its effects, not its uses or its choices.
import type { Effect as EngineEffect, PackIndex } from 'srd-rules-engine';

/** Kinds a character holds, which another may put on them (an aura). */
const HELD_KINDS: ReadonlySet<string> = new Set(['feature', 'trait', 'feat']);
/** What belongs to who holds the entry. */
const HOLDERS_ONLY: ReadonlySet<string> = new Set(['uses', 'spends', 'choice']);

const lentEffects = (effects: readonly EngineEffect[]): EngineEffect[] =>
  effects.flatMap((e): EngineEffect[] => {
    if (HOLDERS_ONLY.has(e.type)) return [];
    return e.type === 'when' ? [{ ...e, effects: lentEffects(e.effects) }] : [e];
  });

/** The index with the entries of `ids` that somebody else put on the character giving only their effects. */
export function withLent(index: PackIndex, ids: readonly string[]): PackIndex {
  const lent = ids.flatMap((id) => {
    const entry = index.get(id);
    return entry && HELD_KINDS.has(entry.kind) ? [[id, { ...entry, effects: lentEffects(entry.effects) }] as const] : [];
  });
  return lent.length === 0 ? index : new Map([...index, ...lent]);
}
