// What keeps a pack from being added though each of its fields is valid: a level table with holes, which would make a sheet
// with something missing and no warning, and fields nothing reads. A pack accepted before these checks still loads.
import type { AnyPack } from '../any.ts';
import { effectsIn, type Effect } from './effects.ts';
import { ACTION_LISTS } from './monster.ts';
import type { ContentEntry, ContentPack } from './schema.ts';

type Facts = Readonly<Record<string, unknown>>;

interface Row {
  readonly level: number;
  readonly spellSlots?: readonly number[];
  readonly spellsKnown?: number;
  readonly classSpecific?: Facts;
}

interface Casting {
  readonly startsAtLevel: number;
  readonly preparation: { readonly type: string, readonly fromTable?: boolean };
}

const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Effects that are accepted and that the sheet does not show yet; an advantage only moves passive Perception. */
const IDLE_EFFECTS: ReadonlySet<Effect['type']> = new Set([
  'carryingCapacity', 'd20Floor', 'rollDie', 'extraDamage', 'damageReduction', 'spellDamage', 'spellHealing', 'selfHeal', 'checkBoost',
  'rollAdvantage',
]);

/** The entries, the pack's own and those it extends, with an effect that changes nothing yet. */
export const idleEntries = (pack: ContentPack): string[] =>
  Object.entries({ ...pack.entries, ...pack.extends }).flatMap(([id, e]) => (effectsIn(e.effects ?? []).some((effect) => IDLE_EFFECTS.has(effect.type)) ? [id] : []));

const rowsOf = (data: Facts | undefined): readonly Row[] => (data?.['levels'] as readonly Row[] | undefined) ?? [];
const twiceIn = (rows: readonly Row[]): number[] => [...new Set(rows.map((r) => r.level).filter((level, i, all) => all.indexOf(level) !== i))];
const listed = (levels: readonly number[]): string => levels.join(', ');

function classProblems(data: Facts): string[] {
  const rows = rowsOf(data);
  const missing = LEVELS.filter((level) => !rows.some((r) => r.level === level));
  const twice = twiceIn(rows);
  const casting = data['spellcasting'] as Casting | undefined;
  const casts = casting === undefined ? [] : rows.filter((r) => r.level >= casting.startsAtLevel);
  const noSlots = casts.filter((r) => !r.spellSlots?.some((n) => n > 0)).map((r) => r.level);
  const counted = casting?.preparation.type === 'known' || casting?.preparation.fromTable === true;
  const noSpells = counted ? casts.filter((r) => r.spellsKnown === undefined).map((r) => r.level) : [];
  return [
    ...(missing.length > 0 ? [`data.levels: no row for level ${listed(missing)}`] : []),
    ...(twice.length > 0 ? [`data.levels: more than one row for level ${listed(twice)}`] : []),
    ...(noSlots.length > 0 ? [`data.levels: the class casts spells and has no spellSlots at level ${listed(noSlots)}`] : []),
    ...(noSpells.length > 0 ? [`data.levels: no spellsKnown at level ${listed(noSpells)}`] : []),
  ];
}

/** The columns of the class's table an effect reads, each with the level it starts to count from. */
function columnsOf(effects: readonly Effect[], from: number): { readonly name: string, readonly from: number }[] {
  return effectsIn(effects).flatMap((e) => {
    if (e.type === 'choice') return e.chooseBy === undefined ? [] : [{ name: e.chooseBy, from }];
    if ((e.type !== 'uses' && e.type !== 'featureValue') || typeof e.term !== 'object' || !('table' in e.term)) return [];
    return [{ name: e.term.table, from: Math.max(from, e.minLevel ?? 1) }];
  });
}

/** The class whose table the entry reads, when it is told by the entry or by its subclass. */
function classOf(id: string, entry: ContentEntry, pack: ContentPack): string | undefined {
  if (entry.kind === 'class') return id;
  const { class: cls, subclass } = (entry.data ?? {}) as { readonly class?: string, readonly subclass?: string };
  return cls ?? (subclass === undefined ? undefined : pack.entries[subclass]?.parent);
}

function columnProblems(id: string, entry: ContentEntry, pack: ContentPack): string[] {
  const cls = classOf(id, entry, pack);
  const table = cls === undefined ? undefined : pack.entries[cls];
  if (table?.kind !== 'class') return [];
  const level = entry.kind === 'class' ? 1 : ((entry.data?.['level'] as number | undefined) ?? 1);
  return columnsOf(entry.effects ?? [], level).flatMap(({ name, from }) => {
    const without = rowsOf(table.data).filter((r) => r.level >= from && !Object.hasOwn(r.classSpecific ?? {}, name)).map((r) => r.level);
    return without.length > 0 ? [`${cls} has no column ${name} at level ${listed(without)}`] : [];
  });
}

/** `classData` gives the facts of a class of any loaded pack. */
function subclassProblems(entry: ContentEntry, classData: (id: string) => Facts | undefined): string[] {
  const twice = twiceIn(rowsOf(entry.data));
  const castsAlready = entry.data?.['spellcasting'] !== undefined && entry.parent !== undefined && classData(entry.parent)?.['spellcasting'] !== undefined;
  return [
    ...(twice.length > 0 ? [`data.levels: more than one row for level ${listed(twice)}`] : []),
    ...(castsAlready ? [`data.spellcasting: ${entry.parent} casts spells already; add to its list with expanded or spells`] : []),
  ];
}

const UNREAD = 'nothing reads it';
const EARLIER_ACTION_FIELDS = ['attackBonus', 'damage', 'dc'];

const actionProblems = (data: Facts): string[] =>
  ACTION_LISTS.flatMap((list) =>
    ((data[list] as readonly (Facts & { readonly key: string })[] | undefined) ?? []).flatMap((action) =>
      EARLIER_ACTION_FIELDS.filter((field) => action[field] !== undefined).map((field) => `data.${list}.${action.key}.${field}: ${UNREAD}; use attack or save`),
    ),
  );

function entryProblems(id: string, entry: ContentEntry, pack: ContentPack, classData: (id: string) => Facts | undefined): string[] {
  return [
    ...(entry.media === undefined ? [] : [`media: ${UNREAD}`]),
    ...(entry.kind === 'class' ? classProblems(entry.data ?? {}) : []),
    ...(entry.kind === 'subclass' ? subclassProblems(entry, classData) : []),
    ...(entry.kind === 'monster' ? actionProblems(entry.data ?? {}) : []),
    ...columnProblems(id, entry, pack),
  ];
}

/** What of `pack` is unfinished, or would do nothing beside `others`; `live` resolves a retired id. */
export function unfinished(pack: ContentPack, others: readonly AnyPack[], live: (id: string) => string): string[] {
  const all = [pack, ...others];
  const classData = (id: string): Facts | undefined => all.map((p) => p.entries[live(id)]?.data as Facts | undefined).find((data) => data !== undefined);
  return [
    ...Object.entries(pack.entries).flatMap(([id, e]) => entryProblems(id, e, pack, classData).map((problem) => `${id}: ${problem}`)),
    ...Object.entries(pack.extends ?? {}).flatMap(([id, e]) =>
      (['text', 'visibility', 'media'] as const).filter((field) => e[field] !== undefined).map((field) => `extends ${id}: ${field}: ${UNREAD}`),
    ),
  ];
}
