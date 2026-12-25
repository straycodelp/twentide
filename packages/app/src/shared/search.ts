// The one search over the content of the campaign: whatever a pack has that there is something to read of. A pack
// holds a few thousand entries at most, so each query reads them all.
import { inLanguage, type Content } from '../content.ts';
import { LOCALES, type Locale } from '../i18n/index.ts';

export const GROUPS = ['rule', 'spell', 'class', 'feature', 'feat', 'origin', 'item', 'monster'] as const;
export type Group = (typeof GROUPS)[number];
/** What the campaign itself has to find, listed before the content. */
export const OWN_GROUPS = ['character', 'journal'] as const;
export type OwnGroup = (typeof OWN_GROUPS)[number];
export type Filter = OwnGroup | Group | 'all';

export const KINDS: Readonly<Record<Group, readonly string[]>> = {
  rule: ['condition', 'rule', 'property', 'skill', 'ability', 'alignment', 'school', 'language', 'damage', 'component', 'resource', 'deity'],
  spell: ['spell'],
  class: ['class', 'subclass'],
  feature: ['feature', 'trait', 'option'],
  feat: ['feat'],
  origin: ['species', 'subspecies', 'background'],
  item: ['item'],
  // A player is offered none: see the content's `idsOfKind`.
  monster: ['monster'],
};

/** The kinds never searched, each with why. */
export const UNSEARCHED: Readonly<Record<string, string>> = {
  proficiency: 'only a name, which a skill or an item already has',
  reserve: 'a counter of points, told by the feature that fills it',
  sound: 'nothing to read',
  scene: 'nothing to read',
};

/** Over every group, fewer letters than this would match most of the content. */
const MIN_QUERY = 2;
/** A text is read from this many letters on: shorter ones are in nearly all of them. */
const MIN_TEXT_QUERY = 3;

/** What a query is matched with. */
interface Searchable {
  readonly id: string
  readonly group: OwnGroup | Group
  readonly name: string
  /** The names it answers to, folded. */
  readonly names: readonly string[]
  /** The text it is found by, folded. */
  readonly text: string
}

export interface Own extends Searchable {
  readonly group: OwnGroup
  /** The line under the name. */
  readonly detail: string
  /** What there is to read; null for what opens elsewhere. */
  readonly body: string | null
}

export interface Indexed extends Searchable {
  readonly group: Group
  readonly kind: string
  /** The English name, when the entry is read in another language and it differs: it is the one in the manuals. */
  readonly other: string | null
  /** What it comes from, which tells apart entries of the same name. */
  readonly from: Origin
}

export const isOwn = (entry: Indexed | Own): entry is Own => 'detail' in entry;

export interface Origin {
  readonly ids: readonly string[]
  readonly level: number | null
}

/** Lower case, without accents, with one kind of apostrophe. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();

/** An entry's description and the texts of its parts, in `locale` or in the language it has. */
function textOf(content: Content, id: string, locale: Locale): string {
  const texts = content.entry(id)?.text;
  const own = (texts && inLanguage(texts, locale, (text) => text)) ?? {};
  const parts = Object.entries(own).flatMap(([key, value]) => (key.startsWith('traits.') || key === 'summary' ? [value ?? ''] : []));
  return [content.descOf(id, locale), ...parts].join(' ');
}

/** Its names in every language it has: a pack may be in one the app is not. */
const namesOf = (content: Content, id: string): string[] => Object.values(content.entry(id)?.text ?? {}).flatMap((text) => (text?.name === undefined ? [] : [text.name]));

/** Which species have each trait, for certain or by choice. */
function speciesOfTraits(content: Content): ReadonlyMap<string, readonly string[]> {
  const pairs = content.idsOfKind('species').flatMap((species) =>
    (content.entry(species)?.effects ?? []).flatMap((effect) => {
      const traits = effect.type === 'trait' && effect.id !== undefined ? [effect.id] : effect.grants === 'trait' ? (effect.from ?? []) : [];
      return traits.map((trait) => [trait, species] as const);
    }),
  );
  return pairs.reduce((map, [trait, species]) => {
    const known = map.get(trait) ?? [];
    return known.includes(species) ? map : map.set(trait, [...known, species]);
  }, new Map<string, readonly string[]>());
}

function originOf(content: Content, id: string, species: ReadonlyMap<string, readonly string[]>): Origin {
  const entry = content.entry(id);
  const { class: cls, subclass, level } = (entry?.data ?? {}) as { readonly class?: string, readonly subclass?: string, readonly level?: number };
  const owner = content.parentOf(id) ?? subclass ?? cls;
  return { ids: owner === undefined ? (species.get(id) ?? []) : [owner], level: level ?? null };
}

export function indexOf(content: Content, locale: Locale): readonly Indexed[] {
  const languages = Object.keys(LOCALES) as Locale[];
  const species = speciesOfTraits(content);
  return GROUPS.flatMap((group) =>
    KINDS[group].flatMap((kind) =>
      content.idsOfKind(kind).flatMap((id): Indexed[] => {
        // A trait with no text is one answer to a choice (`Acid`), told by the trait that offers it.
        if (kind === 'trait' && content.descOf(id, locale) === '') return [];
        const name = content.nameOf(id, locale);
        const names = [...new Set(languages.map((l) => content.nameOf(id, l)))];
        return [{ id, group, kind, name, other: locale === 'en' ? null : (names.find((n) => n !== name) ?? null), from: originOf(content, id, species), names: [...new Set([...names, ...namesOf(content, id)])].map(fold), text: fold(textOf(content, id, locale)) }];
      }),
    ),
  );
}

const startsAWord = (name: string, word: string): boolean => name.startsWith(word) || name.includes(` ${word}`) || name.includes(`'${word}`) || name.includes(`(${word}`);

/** How well an entry answers, the best lowest; null when some word is nowhere in it. */
function rank(entry: Searchable, query: string, words: readonly string[]): number | null {
  const { names, text } = entry;
  if (names.includes(query)) return 0;
  if (names.some((n) => n.startsWith(query))) return 1;
  if (names.some((n) => words.every((w) => startsAWord(n, w)))) return 2;
  if (names.some((n) => words.every((w) => n.includes(w)))) return 3;
  if (query.length < MIN_TEXT_QUERY) return null;
  return words.every((w) => text.includes(w) || names.some((n) => n.includes(w))) ? 4 : null;
}

interface Scored<T> {
  readonly entry: T
  readonly score: number
}

const byName = (a: Searchable, b: Searchable): number => a.name.localeCompare(b.name);

/** The entries that answer `typed`, the best first and by name among equals. With nothing typed, a group whole. */
function scored<T extends Searchable>(index: readonly T[], typed: string, filter: Filter): readonly Scored<T>[] {
  const query = fold(typed).trim().replace(/\s+/g, ' ');
  const within = filter === 'all' ? index : index.filter((entry) => entry.group === filter);
  if (query === '') return filter === 'all' ? [] : within.toSorted(byName).map((entry) => ({ entry, score: 0 }));
  if (filter === 'all' && query.length < MIN_QUERY) return [];
  const words = query.split(' ');
  return within
    .flatMap((entry) => {
      const score = rank(entry, query, words);
      return score === null ? [] : [{ entry, score }];
    })
    .toSorted((a, b) => a.score - b.score || byName(a.entry, b.entry));
}

export const search = <T extends Searchable>(index: readonly T[], typed: string, filter: Filter): readonly T[] => scored(index, typed, filter).map(({ entry }) => entry);

/** The groups `entries` have something in, the campaign's own first. */
export function groupsOf(entries: readonly Searchable[]): readonly (OwnGroup | Group)[] {
  const present = new Set(entries.map((e) => e.group));
  return [...OWN_GROUPS, ...GROUPS].filter((group) => present.has(group));
}

export interface Found<T> {
  readonly group: OwnGroup | Group
  readonly entries: readonly T[]
}

/** What answers `typed` over everything, by group: first the group with the best answer. */
export function searchGroups<T extends Searchable>(index: readonly T[], typed: string): readonly Found<T>[] {
  const found = scored(index, typed, 'all');
  return groupsOf(found.map(({ entry }) => entry))
    .map((group) => found.filter(({ entry }) => entry.group === group))
    .toSorted((a, b) => (a[0]?.score ?? 0) - (b[0]?.score ?? 0))
    .flatMap((of) => (of[0] === undefined ? [] : [{ group: of[0].entry.group, entries: of.map(({ entry }) => entry) }]));
}
