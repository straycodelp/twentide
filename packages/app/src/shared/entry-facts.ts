// What a found entry says beside its description: a spell's casting, an item's numbers, a species' traits. A pack of
// format 1 writes much of this out in words, which are shown as they are.
import type { Content, PackEntry } from '../content.ts';
import { LOCALES, type Locale, type MessageKey, type Translate, type Unit } from '../i18n/index.ts';

export interface Say {
  readonly t: Translate
  readonly locale: Locale
  readonly unit: Unit
  readonly distance: (feet: number) => string
}

export interface Line {
  readonly key: string
  readonly label: string
  readonly value: string
}

export interface EntryFacts {
  readonly lines: readonly Line[]
  /** The description, and what has a name of its own under it (a species' traits). */
  readonly parts: readonly { readonly name: string | null, readonly text: string }[]
  /** Other entries the pack points to. */
  readonly see: readonly string[]
}

type Data = Readonly<Record<string, unknown>>;
type Value = string | null | undefined | false;

const KG_PER_POUND = 0.5;

const record = (value: unknown): Data | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Data) : null);
const textual = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const numeric = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const listed = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
/** A word of the rules' own vocabulary, or the words a pack wrote instead. */
const word = (t: Translate, group: string, value: unknown): string | null => {
  const raw = textual(value);
  if (raw === null) return null;
  const key = `${group}.${raw}`;
  return key in LOCALES.en ? t(key as MessageKey) : raw;
};
/** The name of an SRD entry a slug stands for; other words stay as written. */
const named = (content: Content, kind: string, value: unknown, locale: Locale): string | null => {
  const raw = textual(value);
  if (raw === null) return null;
  const id = raw.includes(':') ? raw : `srd52:${kind}/${raw}`;
  return content.entry(id) === null ? raw : content.nameOf(id, locale);
};

function lineList(say: Say, values: readonly (readonly [string, Value])[]): Line[] {
  return values.flatMap(([key, value]) => (value ? [{ key, label: say.t(`search.fact.${key}` as MessageKey), value }] : []));
}

function spellLines(content: Content, data: Data, text: Readonly<Record<string, string | undefined>>, say: Say): Line[] {
  const { t, locale } = say;
  const level = numeric(data['level']);
  const components = textual(data['components']) ?? listed(data['components']).join(', ');
  return lineList(say, [
    ['level', level === null ? null : level === 0 ? t('spells.cantrip') : t('spells.level', { level })],
    ['school', named(content, 'school', data['school'], locale)],
    ['castingTime', text['castingTime']],
    ['range', text['range']],
    ['components', [components, text['material'] && `(${text['material']})`].filter(Boolean).join(' ')],
    ['duration', text['duration']],
    ['concentration', data['concentration'] === true && t('search.yes')],
    ['ritual', data['ritual'] === true && t('search.yes')],
    ['classes', listed(data['classes']).map((c) => named(content, 'class', c, locale)).join(', ')],
  ]);
}

function itemLines(content: Content, data: Data, say: Say): Line[] {
  const { t, locale, unit } = say;
  const weapon = record(data['weapon']);
  const armor = record(data['armor']);
  const cost = record(data['cost']);
  const weight = numeric(data['weight']);
  const hit = (value: unknown): string | null => {
    const d = record(value);
    return d === null ? null : `${String(d['dice'])} ${word(t, 'damage', d['type']) ?? ''}`.trim();
  };
  const one = hit(weapon?.['damage']);
  const two = hit(weapon?.['twoHandedDamage']);
  const names = (ids: readonly string[]): string => ids.map((id) => content.nameOf(id, locale)).join(', ');
  const base = numeric(armor?.['base']);
  return lineList(say, [
    ['category', word(t, 'search.category', data['category'])],
    ['rarity', word(t, 'search.rarity', data['rarity'])],
    ['attunement', data['attunement'] === true && t('search.yes')],
    ['cost', cost && `${String(cost['amount'])} ${word(t, 'coin', cost['unit']) ?? ''}`],
    ['weight', weight === null ? null : unit === 'm' ? `${weight * KG_PER_POUND} kg` : `${weight} lb`],
    ['damage', one && two ? t('search.twoHanded', { one, two }) : one],
    ['properties', names(listed(weapon?.['properties']))],
    ['mastery', textual(weapon?.['mastery']) && names(listed([weapon?.['mastery']]))],
    ['armor', base === null ? null : armor?.['category'] === 'shield' ? `+${base}` : armor?.['dexBonus'] === true ? t('search.withDex', { base }) : String(base)],
  ]);
}

/** A species' numbers and what a feat asks. */
function otherLines(entry: PackEntry, data: Data, say: Say): Line[] {
  const speed = numeric(data['speed']);
  return lineList(say, [
    ['size', word(say.t, 'search.size', data['size'])],
    ['speed', speed === null ? textual(data['speed']) : say.distance(speed)],
    ['prerequisite', entry.kind === 'feat' && (textual(entry.text[say.locale]?.prerequisite) ?? textual(entry.text.en?.prerequisite) ?? textual(data['prereq']))],
  ]);
}

/** The traits a species has for certain: those written in it, then those it names. */
function traitsOf(content: Content, entry: PackEntry, locale: Locale): EntryFacts['parts'] {
  const own = entry.text[locale] ?? entry.text.en ?? entry.text.it ?? {};
  const written = Object.keys(own).flatMap((key) => {
    const n = /^traits\.(\d+)\.name$/.exec(key)?.[1];
    return n === undefined ? [] : [{ name: own[key] ?? '', text: own[`traits.${n}.desc`] ?? '' }];
  });
  const given = (entry.effects ?? []).flatMap((effect) => (effect.type === 'trait' && effect.id !== undefined ? [{ name: content.nameOf(effect.id, locale), text: content.descOf(effect.id, locale) }] : []));
  return [...written, ...given];
}

export function factsOf(content: Content, id: string, say: Say): EntryFacts {
  const entry = content.entry(id);
  if (entry === null) return { lines: [], parts: [], see: [] };
  const data: Data = entry.data ?? {};
  const own = entry.text[say.locale] ?? entry.text.en ?? entry.text.it ?? {};
  const desc = content.descOf(id, say.locale) || own['summary'] || '';
  const described = desc === '' ? [] : [{ name: null, text: desc }];
  const lines =
    entry.kind === 'spell' ? spellLines(content, data, own, say) : entry.kind === 'item' ? itemLines(content, data, say) : otherLines(entry, data, say);
  const higher = own['higherLevel'] ? [{ name: say.t('search.higherLevel'), text: own['higherLevel'] }] : [];
  const traits = entry.kind === 'species' || entry.kind === 'subspecies' ? traitsOf(content, entry, say.locale) : [];
  return { lines, parts: [...described, ...higher, ...traits], see: listed(data['see']).filter((other) => content.entry(other) !== null) };
}
