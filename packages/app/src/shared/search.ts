// The one search over the content of the campaign: rules, spells, feats, species and items. A pack holds a few
// thousand entries at most, so each query reads them all.
import type { Content } from '../content.ts';
import { LOCALES, type Locale } from '../i18n/index.ts';

export const GROUPS = ['rule', 'spell', 'feat', 'species', 'item'] as const;
export type Group = (typeof GROUPS)[number];
export type Filter = Group | 'all';

const KINDS: Readonly<Record<Group, readonly string[]>> = {
  rule: ['condition', 'rule', 'property', 'skill'],
  spell: ['spell'],
  feat: ['feat'],
  species: ['species', 'subspecies'],
  item: ['item'],
};

/** Over every group, fewer letters than this would match most of the content. */
const MIN_QUERY = 2;
/** A text is read from this many letters on: shorter ones are in nearly all of them. */
const MIN_TEXT_QUERY = 3;

export interface Indexed {
  readonly id: string
  readonly group: Group
  readonly kind: string
  readonly name: string
  /** The name in another language, when it differs: many know the English one. */
  readonly other: string | null
  readonly names: readonly string[]
  readonly text: string
}

/** Lower case, without accents, with one kind of apostrophe. */
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();

/** An entry's description and the texts of its parts, in `locale` or in the language it has. */
function textOf(content: Content, id: string, locale: Locale): string {
  const texts = content.entry(id)?.text;
  const own = texts?.[locale] ?? texts?.en ?? texts?.it ?? {};
  const parts = Object.entries(own).flatMap(([key, value]) => (key.startsWith('traits.') || key === 'summary' ? [value ?? ''] : []));
  return [content.descOf(id, locale), ...parts].join(' ');
}

export function indexOf(content: Content, locale: Locale): readonly Indexed[] {
  const languages = Object.keys(LOCALES) as Locale[];
  return GROUPS.flatMap((group) =>
    KINDS[group].flatMap((kind) =>
      content.idsOfKind(kind).map((id): Indexed => {
        const name = content.nameOf(id, locale);
        const names = [...new Set(languages.map((l) => content.nameOf(id, l)))];
        return { id, group, kind, name, other: names.find((n) => n !== name) ?? null, names: names.map(fold), text: fold(textOf(content, id, locale)) };
      }),
    ),
  );
}

const startsAWord = (name: string, word: string): boolean => name.startsWith(word) || name.includes(` ${word}`) || name.includes(`'${word}`) || name.includes(`(${word}`);

/** How well an entry answers, the best lowest; null when some word is nowhere in it. */
function rank(entry: Indexed, query: string, words: readonly string[]): number | null {
  const { names, text } = entry;
  if (names.includes(query)) return 0;
  if (names.some((n) => n.startsWith(query))) return 1;
  if (names.some((n) => words.every((w) => startsAWord(n, w)))) return 2;
  if (names.some((n) => words.every((w) => n.includes(w)))) return 3;
  if (query.length < MIN_TEXT_QUERY) return null;
  return words.every((w) => text.includes(w) || names.some((n) => n.includes(w))) ? 4 : null;
}

/** The entries that answer `typed`, the best first and by name among equals. With nothing typed, a group whole. */
export function search(index: readonly Indexed[], typed: string, filter: Filter): readonly Indexed[] {
  const query = fold(typed).trim().replace(/\s+/g, ' ');
  const within = filter === 'all' ? index : index.filter((entry) => entry.group === filter);
  const byName = (a: Indexed, b: Indexed): number => a.name.localeCompare(b.name);
  if (query === '') return filter === 'all' ? [] : within.toSorted(byName);
  if (filter === 'all' && query.length < MIN_QUERY) return [];
  const words = query.split(' ');
  return within
    .flatMap((entry) => {
      const score = rank(entry, query, words);
      return score === null ? [] : [{ entry, score }];
    })
    .toSorted((a, b) => a.score - b.score || byName(a.entry, b.entry))
    .map(({ entry }) => entry);
}
