// What a found entry says beside its description: a spell's casting, an item's numbers, a species' traits. A pack of
// format 1 writes much of this out in words, which are shown as they are.
import { inLanguage, type Content, type PackEntry } from '../content.ts';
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
  /** Other entries it leads to, under what they are to it. */
  readonly links: readonly Link[]
}

export interface Link {
  readonly label: string
  readonly ids: readonly string[]
}

type Data = Readonly<Record<string, unknown>>;
type Value = string | null | undefined | false;

const KG_PER_POUND = 0.5;

export const record = (value: unknown): Data | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Data) : null);
export const textual = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
export const numeric = (value: unknown): number | null => (typeof value === 'number' ? value : null);
export const listed = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
/** A word of the rules' own vocabulary, or the words a pack wrote instead. */
export const word = (t: Translate, group: string, value: unknown): string | null => {
  const raw = textual(value);
  if (raw === null) return null;
  const key = `${group}.${raw}`;
  return key in LOCALES.en ? t(key as MessageKey) : raw;
};
/** The name of an SRD entry a slug stands for; other words stay as written. */
export const named = (content: Content, kind: string, value: unknown, locale: Locale): string | null => {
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

const abilities = (t: Translate, value: unknown): string => listed(value).map((ability) => word(t, 'ability', ability)).join(', ');

function classLines(data: Data, say: Say): Line[] {
  const die = numeric(data['hitDie']);
  return lineList(say, [
    ['hitDie', die === null ? null : `d${die}`],
    ['primaryAbility', abilities(say.t, data['primaryAbility'])],
  ]);
}

/** Whose a subclass, a feature or an option is. */
function ownerLines(content: Content, id: string, data: Data, say: Say): Line[] {
  const { locale } = say;
  const name = (value: unknown): string | null => {
    const of = textual(value);
    return of === null ? null : content.nameOf(of, locale);
  };
  const kind = content.entry(id)?.kind;
  const level = numeric(data['level']);
  return lineList(say, [
    ['class', name(kind === 'subclass' ? content.parentOf(id) : data['class'])],
    ['subclass', name(data['subclass'])],
    ['feature', kind === 'option' && name(content.parentOf(id))],
    ['level', level === null ? null : String(level)],
  ]);
}

function backgroundLines(content: Content, entry: PackEntry, data: Data, say: Say): Line[] {
  const given = (entry.effects ?? []).flatMap((effect) =>
    effect.type === 'proficiency' && effect.target !== undefined ? [named(content, effect.category === 'skill' ? 'skill' : 'proficiency', effect.target, say.locale)] : [],
  );
  return lineList(say, [
    ['abilityScores', abilities(say.t, data['abilityScores'])],
    ['proficiencies', given.join(', ')],
  ]);
}

function languageLines(data: Data, text: Readonly<Record<string, string | undefined>>, say: Say): Line[] {
  return lineList(say, [
    ['type', word(say.t, 'search.language', data['type'])],
    ['note', text['note']],
  ]);
}

/** The features of a class or a subclass, level by level. */
function levelLinks(content: Content, data: Data, say: Say): Link[] {
  const levels = Array.isArray(data['levels']) ? data['levels'] : [];
  return levels.flatMap((value) => {
    const row = record(value);
    const level = numeric(row?.['level']);
    const ids = listed(row?.['features']).filter((id) => content.entry(id) !== null);
    return level === null || ids.length === 0 ? [] : [{ label: say.t('spells.level', { level }), ids }];
  });
}

function linksOf(content: Content, id: string, entry: PackEntry, data: Data, say: Say): Link[] {
  const childrenOf = (kind: string): string[] => content.idsOfKind(kind).filter((other) => content.parentOf(other) === id);
  const under = (label: MessageKey, ids: readonly string[]): Link[] => (ids.length === 0 ? [] : [{ label: say.t(label), ids }]);
  const see = under('search.see', listed(data['see']).filter((other) => content.entry(other) !== null));
  switch (entry.kind) {
    case 'class':
      return [...under('search.subclasses', childrenOf('subclass')), ...levelLinks(content, data, say), ...see];
    case 'subclass':
      return [...levelLinks(content, data, say), ...see];
    case 'species':
      return [...under('search.lineages', childrenOf('subspecies')), ...see];
    case 'feature':
      return [...under('search.options', childrenOf('option')), ...see];
    case 'background':
      return [...under('search.kind.feat', (entry.effects ?? []).flatMap((e) => (e.type === 'trait' && e.id?.includes(':feat/') ? [e.id] : []))), ...see];
    default:
      return see;
  }
}

function linesOf(content: Content, id: string, entry: PackEntry, data: Data, text: Readonly<Record<string, string | undefined>>, say: Say): Line[] {
  switch (entry.kind) {
    case 'spell':
      return spellLines(content, data, text, say);
    case 'item':
      return itemLines(content, data, say);
    case 'class':
      return classLines(data, say);
    case 'subclass':
    case 'feature':
    case 'option':
      return ownerLines(content, id, data, say);
    case 'background':
      return backgroundLines(content, entry, data, say);
    case 'language':
      return languageLines(data, text, say);
    default:
      return otherLines(entry, data, say);
  }
}

/** A species' numbers and what a feat asks. */
function otherLines(entry: PackEntry, data: Data, say: Say): Line[] {
  const speed = numeric(data['speed']);
  return lineList(say, [
    ['size', word(say.t, 'search.size', data['size'])],
    ['speed', speed === null ? textual(data['speed']) : say.distance(speed)],
    ['prerequisite', entry.kind === 'feat' && (textual(inLanguage(entry.text, say.locale, (text) => text['prerequisite'])) ?? textual(data['prereq']))],
  ]);
}

/** The traits a species has for certain: those written in it, then those it names. */
function traitsOf(content: Content, entry: PackEntry, locale: Locale): EntryFacts['parts'] {
  const own = inLanguage(entry.text, locale, (text) => text) ?? {};
  const written = Object.keys(own).flatMap((key) => {
    const n = /^traits\.(\d+)\.name$/.exec(key)?.[1];
    return n === undefined ? [] : [{ name: own[key] ?? '', text: own[`traits.${n}.desc`] ?? '' }];
  });
  const given = (entry.effects ?? []).flatMap((effect) => (effect.type === 'trait' && effect.id !== undefined ? [{ name: content.nameOf(effect.id, locale), text: content.descOf(effect.id, locale) }] : []));
  return [...written, ...given];
}

export function factsOf(content: Content, id: string, say: Say): EntryFacts {
  const entry = content.entry(id);
  if (entry === null) return { lines: [], parts: [], links: [] };
  const data: Data = entry.data ?? {};
  const own = inLanguage(entry.text, say.locale, (text) => text) ?? {};
  const desc = content.descOf(id, say.locale) || own['summary'] || '';
  const described = desc === '' ? [] : [{ name: null, text: desc }];
  const lines = linesOf(content, id, entry, data, own, say);
  const higher = own['higherLevel'] ? [{ name: say.t('search.higherLevel'), text: own['higherLevel'] }] : [];
  const traits = entry.kind === 'species' || entry.kind === 'subspecies' ? traitsOf(content, entry, say.locale) : [];
  return { lines, parts: [...described, ...higher, ...traits], links: linksOf(content, id, entry, data, say) };
}
