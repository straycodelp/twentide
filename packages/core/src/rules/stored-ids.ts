// Saved data keeps the ids it was written with: what finds a counter, a choice or a member of a record by an id
// looks for every id that stands for the same entry.
import type { AnyPack } from '../packs/any.ts';

type Resolve = (id: string) => string | null;

const FREE_SPELL = /^free:([^:]+:[^:]+):([^:]+:[^:]+)$/;
const USES = 'uses:';
const RESERVE = 'reserve:';

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/**
 * The live id of a counter: the engine names it by its entry (`uses:`, `reserve:`), by the entry and the spell it casts (`free:`), or
 * by the slug of its class (`rage:barbarian`). A slug that a class still has stays its own.
 */
export function counterIds(packs: readonly AnyPack[], resolve: Resolve): (id: string) => string {
  const classes = new Set(packs.flatMap((p) => Object.entries(p.entries).flatMap(([id, e]) => (e.kind === 'class' ? [id] : []))));
  const taken = new Set([...classes].map(slugOf));
  const slugs = new Map(
    packs.flatMap((p) => Object.keys(p.aliases ?? {})).flatMap((from) => {
      const to = resolve(from);
      return to !== null && classes.has(to) && !taken.has(slugOf(from)) ? [[slugOf(from), slugOf(to)] as const] : [];
    }),
  );
  const live = (id: string): string => resolve(id) ?? id;
  return (id) => {
    if (id.startsWith(USES)) return `${USES}${live(id.slice(USES.length))}`;
    if (id.startsWith(RESERVE)) return `${RESERVE}${live(id.slice(RESERVE.length))}`;
    const free = FREE_SPELL.exec(id);
    if (free) return `free:${live(free[1] ?? '')}:${live(free[2] ?? '')}`;
    const cut = id.indexOf(':');
    const slug = slugs.get(id.slice(cut + 1));
    return slug === undefined ? id : `${id.slice(0, cut + 1)}${slug}`;
  };
}

/**
 * The counter of `has`, those of one character, that a live id names. A format 1 pack names a reserve by a bare word
 * (`reserve:points`): it stands for the first reserve with that slug the character has, so a pack added later takes no
 * points.
 */
export function counterAmong(id: string, has: readonly { readonly id: string }[]): string {
  if (!id.startsWith(RESERVE) || id.includes('/') || has.some((r) => r.id === id)) return id;
  const end = `:reserve/${id.slice(RESERVE.length)}`;
  return has.find((r) => r.id.startsWith(RESERVE) && r.id.endsWith(end))?.id ?? id;
}

/** The key of a choice with the entry that offers it resolved. */
export function liveChoiceKey(key: string, resolve: Resolve): string {
  const cut = key.lastIndexOf('/');
  const source = cut < 0 ? null : resolve(key.slice(0, cut));
  return source === null ? key : `${source}${key.slice(cut)}`;
}

/** The keys of `record` that stand for `id`, its own first. */
export function keysFor(record: Readonly<Record<string, unknown>>, id: string, liveOf: (key: string) => string | null): string[] {
  const live = liveOf(id) ?? id;
  const others = Object.keys(record).filter((key) => key !== live && liveOf(key) === live);
  return Object.hasOwn(record, live) ? [live, ...others] : others;
}

/** A record by live key; where an old key and a live one meet, the live one wins. */
export function byLiveKey<T>(record: Readonly<Record<string, T>>, liveOf: (key: string) => string): Record<string, T> {
  const entries = Object.entries(record).map(([key, value]) => ({ key, live: liveOf(key), value }));
  return Object.fromEntries([...entries.filter((e) => e.key !== e.live), ...entries.filter((e) => e.key === e.live)].map((e) => [e.live, e.value]));
}
