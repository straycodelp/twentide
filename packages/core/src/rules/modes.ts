// The modes of a feature: its `option` entries, and the counters that live with them.
import type { LoadedEntry, Skipped } from '../packs/engine.ts';
import type { ContentId, ModesFacts } from './types.ts';

type Resolve = (id: string) => string | null;

export interface ModeIndex {
  /** The modes of a feature, by its live id. */
  readonly modes: ReadonlyMap<ContentId, ModesFacts>;
  /** The feature an option belongs to, by the option's live id. */
  readonly parents: ReadonlyMap<ContentId, ContentId>;
  /** The feature whose modes a counter lives with, by the counter's id. */
  readonly counters: ReadonlyMap<string, ContentId>;
  readonly skipped: readonly Skipped[];
}

/** The modes of every entry. A name that no pack has is skipped and listed. */
export function indexModes(entries: readonly LoadedEntry[], resolve: Resolve): ModeIndex {
  const parents = new Map<ContentId, ContentId>();
  const options = new Map<ContentId, ContentId[]>();
  for (const entry of entries) {
    const parent = entry.kind === 'option' && entry.parent !== undefined ? resolve(entry.parent) : null;
    if (parent === null) continue;
    parents.set(entry.id, parent);
    options.set(parent, [...(options.get(parent) ?? []), entry.id]);
  }
  const skipped: Skipped[] = [];
  const modes = new Map(
    entries.flatMap(({ id, play }) => {
      if (play.modes === undefined) return [];
      const { max = 1, duration = null, lasts = 'longRest', pays = 'always', freeChangeWith, by } = play.modes;
      const free = freeChangeWith === undefined ? null : resolve(freeChangeWith);
      if (freeChangeWith !== undefined && free === null) skipped.push({ pack: by, entry: id, problem: 'missing', what: freeChangeWith });
      const facts: ModesFacts = { max, duration, lasts, pays, freeChangeWith: free, options: options.get(id) ?? [] };
      return [[id, facts] as const];
    }),
  );
  const counters = new Map<string, ContentId>();
  for (const { id, play } of entries) {
    for (const counter of play.counters) {
      if (counter.livesWith === undefined) continue;
      const feature = resolve(counter.livesWith);
      if (feature !== null && modes.has(feature)) counters.set(counter.id, feature);
      else skipped.push({ pack: counter.by, entry: id, problem: 'missing', what: counter.livesWith });
    }
  }
  return { modes, parents, counters, skipped };
}
