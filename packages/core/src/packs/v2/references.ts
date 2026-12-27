// What is checked when a pack is added to others: every name in it leads somewhere, in the pack itself or in one it
// requires, so that no pack can be taken away under what uses it. An accepted pack is not refused for this afterwards:
// the engine skips what it does not find.
import type { AnyPack } from '../any.ts';
import { conditionsIn, type Condition } from './conditions.ts';
import { dataProblems } from './data.ts';
import { effectsIn, type Effect } from './effects.ts';
import { conditionsInflicted } from './monster.ts';
import type { ContentExtension, ContentPack } from './schema.ts';
import { unfinished } from './unfinished.ts';
import { isContentId, isProficiency } from './vocabulary.ts';

type Facts = Readonly<Record<string, unknown>>;

/** A name an entry uses: an id, a proficiency (`skill:stealth`), or `kind/slug` for what is named by slug. */
interface Name {
  readonly kind: 'id' | 'proficiency' | 'slug' | 'flag' | 'column';
  readonly value: string;
}

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
};

/** Ids and proficiencies are told by their form, wherever they are written. */
const byForm = (value: unknown): Name[] =>
  strings(value).flatMap((s): Name[] => {
    if (isContentId(s)) return [{ kind: 'id', value: s }];
    return isProficiency(s) ? [{ kind: 'proficiency', value: s }] : [];
  });

const slugs = (kind: string, values: readonly (string | undefined)[]): Name[] =>
  values.flatMap((x): Name[] => (x === undefined ? [] : [{ kind: 'slug', value: `${kind}/${x}` }]));
const column = (name: string | undefined): Name[] => (name === undefined ? [] : [{ kind: 'column', value: name }]);
const flagsIn = (condition: Condition): Name[] => conditionsIn(condition).flatMap((c): Name[] => ('flag' in c ? [{ kind: 'flag', value: c.flag }] : []));

function namesOfEffect(e: Effect): Name[] {
  switch (e.type) {
    case 'when':
      return flagsIn(e.requires);
    case 'proficiency':
      return e.category === 'language' ? slugs('language', [e.target]) : [{ kind: 'proficiency', value: `${e.category}:${e.target}` }];
    case 'choice': {
      const kind = { language: 'language', expertise: 'skill' }[e.grants as string];
      return [...(kind === undefined ? [] : slugs(kind, e.from)), ...column(e.chooseBy)];
    }
    case 'modifier':
    case 'rollAdvantage':
      return slugs('skill', [e.skill]);
    case 'conditionImmunity':
      return slugs('condition', [e.condition]);
    case 'spellDamage':
    case 'spellbookSchool':
      return slugs('school', [e.school]);
    case 'uses':
    case 'featureValue':
      return typeof e.term === 'object' && 'table' in e.term ? column(e.term.table) : [];
    default:
      return [];
  }
}

function namesOfData(kind: string, data: Facts): Name[] {
  if (kind === 'spell') return slugs('school', strings(data['school']));
  if (kind === 'subclass') return slugs('school', (data['spellcasting'] as { readonly schools?: readonly string[] } | undefined)?.schools ?? []);
  if (kind === 'monster') return [...slugs('condition', [...strings(data['conditionImmunities']), ...conditionsInflicted(data)]), ...slugs('skill', Object.keys(data['skills'] ?? {}))];
  return (kind === 'feat' || kind === 'feature') && data['requires'] !== undefined ? flagsIn(data['requires'] as Condition) : [];
}

/** Every name in an entry, or in what extends one. */
export const namesIn = (kind: string, e: ContentExtension): Name[] => [
  ...byForm([e.parent, e.data, e.effects, e.use]),
  ...namesOfData(kind, e.data ?? {}),
  ...effectsIn(e.effects ?? []).flatMap(namesOfEffect),
];

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);
const kindIn = (id: string): string => id.slice(id.indexOf(':') + 1, id.indexOf('/'));
const nameKey = (name: Name): string => `${name.kind} ${name.value}`;

/** The flags anywhere in the effects of either format: both write them the same. */
function flagsOf(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const { type, id } = value as { readonly type?: unknown; readonly id?: unknown };
  return [...(type === 'flag' && typeof id === 'string' ? [id] : []), ...Object.values(value).flatMap(flagsOf)];
}

const columnsOf = (data: Facts): string[] =>
  Array.isArray(data['levels']) ? (data['levels'] as { readonly classSpecific?: object }[]).flatMap((row) => Object.keys(row.classSpecific ?? {})) : [];

/** Every name `pack` gives, as `nameKey` writes it. */
function given(pack: AnyPack): ReadonlySet<string> {
  const entries = Object.entries(pack.entries).flatMap(([id, entry]): Name[] => {
    const data: Facts = entry.data ?? {};
    return [
      { kind: 'id', value: id },
      ...slugs(entry.kind, [slugOf(id)]),
      ...(entry.kind === 'proficiency' ? [{ kind: 'proficiency' as const, value: `${String(data['category'])}:${String(data['target'])}` }] : []),
      ...(entry.kind === 'class' ? columnsOf(data).flatMap(column) : []),
    ];
  });
  const aliases = Object.keys(pack.aliases ?? {}).map((value): Name => ({ kind: 'id', value }));
  const flags = [pack.entries, pack.extends ?? {}].flatMap(flagsOf).map((value): Name => ({ kind: 'flag', value }));
  return new Set([...entries, ...aliases, ...flags].map(nameKey));
}

const shown = (name: Name): string => (name.kind === 'id' || name.kind === 'proficiency' ? name.value : name.kind === 'slug' ? name.value.replace('/', ' ') : `${name.kind} ${name.value}`);

/** The names that neither the pack nor one it requires (`near`) gives; `far` are the other packs. */
function lost(where: string, names: readonly Name[], near: ReadonlySet<string>, far: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const missing = new Map(names.filter((name) => !near.has(nameKey(name))).map((name) => [nameKey(name), name]));
  return [...missing].map(([key, name]) => {
    const owner = [...far].find(([, has]) => has.has(key))?.[0];
    return owner === undefined ? `${where}: nothing is called ${shown(name)}` : `${where}: ${shown(name)} is of ${owner}, which the pack does not require`;
  });
}

/** The names in the format 2 packs of `packs` that none of them gives any more. An extension of an entry that is gone is left out. */
export function lostNames(packs: readonly AnyPack[]): { readonly pack: string, readonly entry: string, readonly name: string }[] {
  const has = new Set(packs.flatMap((p) => [...given(p)]));
  const missing = (pack: string, entry: string, kind: string, e: ContentExtension) =>
    [...new Map(namesIn(kind, e).filter((name) => !has.has(nameKey(name))).map((name) => [nameKey(name), name])).values()].map((name) => ({ pack, entry, name: shown(name) }));
  return packs.flatMap((p) =>
    p.format === 1
      ? []
      : [
          ...Object.entries(p.entries).flatMap(([id, e]) => missing(p.id, id, e.kind, e)),
          ...Object.entries(p.extends ?? {}).flatMap(([id, e]) => (has.has(nameKey({ kind: 'id', value: id })) ? missing(p.id, id, kindIn(id), e) : [])),
        ],
  );
}

/** The entry id that `id` stands for, through the aliases of `packs`. */
function liveId(packs: readonly AnyPack[], id: string): string {
  const seen = new Set<string>();
  let at = id;
  while (!seen.has(at)) {
    seen.add(at);
    at = packs.map((p) => p.aliases?.[at]).find((to) => to !== undefined) ?? at;
  }
  return at;
}

const has = (use: object, added: object | undefined, key: string): boolean => Object.hasOwn(use, key) || Object.hasOwn(added ?? {}, key);

/** What an extension gives twice, and what is wrong in the entry once put together. */
function extensionProblems(key: string, e: ContentExtension, others: readonly AnyPack[]): string[] {
  const id = liveId(others, key);
  const owner = others.find((p) => Object.hasOwn(p.entries, id));
  const entry = owner?.entries[id];
  // That nothing has the entry is said once, by the names.
  if (!owner || !entry) return [];
  const before = others.flatMap((p) => Object.entries(p.extends ?? {}).flatMap(([k, x]) => (liveId(others, k) === id ? [x] : [])));
  // The facts of a format 1 pack without rules are words of its own, which nothing computes.
  const own = owner.format === 1 && owner.engine === undefined ? {} : (entry.data ?? {});
  const data: Facts = Object.assign({}, own, ...before.map((x) => x.data ?? {}));
  const use: object = Object.assign({}, ...[entry, ...before].map((x) => ('use' in x ? x.use : undefined) ?? {}));
  const twice = [
    ...Object.keys(e.data ?? {}).flatMap((k) => (Object.hasOwn(data, k) ? [`data.${k}`] : [])),
    ...Object.keys(e.use ?? {}).flatMap((k) => (Object.hasOwn(use, k) ? [`use.${k}`] : [])),
  ];
  return [
    ...(e.parent !== undefined && e.parent !== entry.parent ? ['another parent'] : []),
    ...(twice.length > 0 ? [`already given: ${twice.join(', ')}`] : []),
    ...(has(use, e.use, 'modes') && has(use, e.use, 'withSpell') ? ['withSpell is for a feature with no modes'] : []),
    ...(has(use, e.use, 'makes') && (has(use, e.use, 'modes') || has(use, e.use, 'withSpell')) ? ['makes is for a feature with no modes and no withSpell'] : []),
    ...(e.data !== undefined && owner.format === 2 ? dataProblems(entry.kind, { ...data, ...e.data }) : []),
  ];
}

/** What keeps `pack` from being added to `others`, the packs already loaded; empty when nothing does. */
export function addingProblems(pack: ContentPack, others: readonly AnyPack[]): string[] {
  const required = new Set((pack.requires ?? []).map((r) => r.id));
  const needed = others.filter((p) => required.has(p.id));
  const near = new Set([pack, ...needed].flatMap((p) => [...given(p)]));
  const far = new Map(others.filter((p) => !required.has(p.id)).map((p) => [p.id, given(p)] as const));
  const hidden = needed.filter((p) => p.visibility === 'dm').map((p) => p.id);
  const classes = new Map(others.flatMap((p) => Object.entries(p.entries).flatMap(([id, e]) => (e.kind === 'class' ? [[slugOf(id), id] as const] : []))));
  return [
    ...(pack.visibility === 'players' && hidden.length > 0 ? [`the players receive this pack and not ${hidden.join(', ')}, which it requires`] : []),
    ...Object.entries(pack.entries).flatMap(([id, e]) => {
      const same = e.kind === 'class' ? classes.get(slugOf(id)) : undefined;
      return [...(same === undefined ? [] : [`${id}: ${same} has the same name, and their levels and counters would be confused`]), ...lost(id, namesIn(e.kind, e), near, far)];
    }),
    ...Object.entries(pack.extends ?? {}).flatMap(([id, e]) => [
      ...lost(`extends ${id}`, [{ kind: 'id', value: id }, ...namesIn(kindIn(id), e)], near, far),
      ...extensionProblems(id, e, others).map((problem) => `extends ${id}: ${problem}`),
    ]),
    ...unfinished(pack, others, (id) => liveId([pack, ...others], id)),
    ...Object.entries(pack.aliases ?? {}).flatMap(([from, to]) => lost(`alias ${from}`, [{ kind: 'id', value: to }], near, far)),
  ];
}
