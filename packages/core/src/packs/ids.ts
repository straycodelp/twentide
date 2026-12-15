// Resolving content ids across the packs a campaign loads. An id is live when a
// loaded pack has it as an entry; a retired id leads, through its pack's alias, to the live one that replaced it.
// Saved data and the log keep the id they recorded: it is resolved when read, never rewritten.
import { PackError } from './errors.ts';
import type { TwentidePack } from './schema.ts';

export interface IdIndex {
  /** The live id that `id` stands for, or null when no loaded pack resolves it. */
  resolve(id: string): string | null;
}

export function indexIds(packs: readonly TwentidePack[]): IdIndex {
  const live = new Set<string>();
  const aliases = new Map<string, string>();
  const packIds = new Set<string>();
  for (const pack of packs) {
    if (packIds.has(pack.id)) throw new PackError('format', `two loaded packs have the id ${pack.id}`);
    packIds.add(pack.id);
    // Entries and aliases of a pack start with its own id (schema), so two packs never claim the same id.
    for (const id of Object.keys(pack.entries)) live.add(id);
    for (const [from, to] of Object.entries(pack.aliases ?? {})) aliases.set(from, to);
  }
  return {
    resolve(id: string): string | null {
      const seen = new Set<string>();
      let current = id;
      while (!live.has(current)) {
        const next = aliases.get(current);
        if (next === undefined || seen.has(current)) return null;
        seen.add(current);
        current = next;
      }
      return current;
    },
  };
}
