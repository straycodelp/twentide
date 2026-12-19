// The names the pack has published, which never stop working: the ids, and the keys of the monsters' actions.
import { ACTION_LISTS, type ContentPack } from '@twentide/core/packs';

/** `<monster id>#<list>.<key>` for an action, which has no alias: its key never changes. */
export function publishedNames(pack: ContentPack): string[] {
  return Object.entries(pack.entries).flatMap(([id, entry]) =>
    entry.kind !== 'monster'
      ? [id]
      : [id, ...ACTION_LISTS.flatMap((list) => ((entry.data?.[list] as readonly { readonly key: string }[] | undefined) ?? []).map((action) => `${id}#${list}.${action.key}`))],
  );
}
