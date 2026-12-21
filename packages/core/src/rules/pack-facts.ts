// What our commands read of an entry's data: its own, with what other packs' `extends` give it.
import type { PackIndex } from 'srd-rules-engine';
import type { AnyPack } from '../packs/any.ts';
import type { ContentId, SpellFacts } from './types.ts';

export interface PackFacts {
  /** Sides of the hit die of each class. */
  readonly hitDice: ReadonlyMap<ContentId, number>;
  readonly spells: ReadonlyMap<ContentId, SpellFacts>;
  /** The classes whose list has the spell. */
  readonly spellClasses: ReadonlyMap<ContentId, readonly ContentId[]>;
  /** The items that ask for attunement. */
  readonly attuned: ReadonlySet<ContentId>;
}

/** Reads every entry; `index` holds the engine's, which lack the data of a pack without rules. */
export function indexFacts(packs: readonly AnyPack[], index: PackIndex): PackFacts {
  const entries = packs.flatMap((pack) =>
    Object.entries(pack.entries).map(([id, entry]) => ({ id, kind: entry.kind, data: { ...entry.data, ...index.get(id)?.data } as Readonly<Record<string, unknown>> })),
  );
  const spells = entries.filter((e) => e.kind === 'spell');
  return {
    hitDice: new Map(entries.flatMap(({ id, kind, data }) => (kind === 'class' && typeof data['hitDie'] === 'number' ? [[id, data['hitDie']] as const] : []))),
    spells: new Map(
      spells.flatMap(({ id, data }) => {
        const level = data['level'];
        if (typeof level !== 'number') return [];
        const facts: SpellFacts = { level, ritual: data['ritual'] === true, concentration: data['concentration'] === true, affects: (index.get(id)?.effects ?? []).length > 0 };
        return [[id, facts] as const];
      }),
    ),
    spellClasses: new Map(
      spells.flatMap(({ id, data }) => (Array.isArray(data['classes']) ? [[id, data['classes'].filter((c): c is string => typeof c === 'string')] as const] : [])),
    ),
    attuned: new Set(entries.flatMap(({ id, kind, data }) => (kind === 'item' && data['attunement'] === true ? [id] : []))),
  };
}
