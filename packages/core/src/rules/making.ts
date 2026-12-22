// The items that features make.
import type { LoadedEntry } from '../packs/engine.ts';
import type { ContentId, MakesFacts } from './types.ts';

/** What each feature makes, of the items `resolve` finds; one left with none makes nothing. */
export function indexMakes(entries: readonly LoadedEntry[], resolve: (id: string) => ContentId | null): ReadonlyMap<ContentId, MakesFacts> {
  return new Map(
    entries.flatMap(({ id, play }): [ContentId, MakesFacts][] => {
      if (play.makes === undefined) return [];
      const { lasts = 'longRest', slot = null } = play.makes;
      const items = [...new Set(play.makes.items.flatMap((item) => resolve(item) ?? []))];
      return items.length === 0 ? [] : [[id, { items, lasts, slot }]];
    }),
  );
}
