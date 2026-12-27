// A monster entry as its stat block reads, from packs of either format: our format's numbers, or the first format's
// words. What an entry does not give is left out.
import { inLanguage, type Content, type PackEntry } from '../content.ts';
import type { MessageKey } from '../i18n/index.ts';
import { listed, named, numeric, record, textual, word, type Line, type Say } from './entry-facts.ts';

export interface AbilityScore {
  readonly ability: string
  readonly score: number
  readonly modifier: number
  readonly save: number
}

export interface Chip {
  readonly text: string
  /** What the table reads first: what to roll, against what, and how far. */
  readonly strong: boolean
}

export interface Action {
  readonly key: string
  readonly name: string
  readonly text: string
  readonly chips: readonly Chip[]
  /** Spells it casts, under how often. */
  readonly spells: readonly Line[]
}

export interface Section {
  readonly id: SectionId
  readonly title: string
  readonly actions: readonly Action[]
}

export interface StatBlock {
  readonly subtitle: string
  readonly defences: readonly Line[]
  readonly abilities: readonly AbilityScore[]
  readonly traits: readonly Line[]
  readonly sections: readonly Section[]
}

type Data = Readonly<Record<string, unknown>>;

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const MOVES = ['climb', 'swim', 'fly', 'burrow'] as const;
const SENSES = ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const;
export const DEFENCES = [
  ['vulnerabilities', 'damageVulnerabilities'],
  ['resistances', 'damageResistances'],
  ['immunities', 'damageImmunities'],
] as const;

/** Each section, with the list our format holds its actions in and the first part of the first format's text keys. */
const SECTIONS = [
  { id: 'special', first: 'traits' },
  { id: 'actions', first: 'actions' },
  { id: 'bonusActions', first: 'bonusActions' },
  { id: 'reactions', first: 'reactions' },
  { id: 'legendary', first: 'legendaryActions' },
] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];

const signed = (n: number): string => (n < 0 ? String(n) : `+${n}`);
const modifierOf = (score: number): number => Math.floor((score - 10) / 2);
export const records = (value: unknown): readonly Data[] => (Array.isArray(value) ? value.map(record).filter((r): r is Data => r !== null) : []);
const joined = (parts: readonly (string | null | undefined | false)[], by = ', '): string => parts.filter(Boolean).join(by);
const line = (key: string, label: string, value: string | null | undefined): Line[] => (value ? [{ key, label, value }] : []);

/** A text of the entry, read by its key. */
export const textOf = (entry: PackEntry, say: Say, key: string): string | null => inLanguage(entry.text, say.locale, (text) => text[key]) ?? null;

const damageName = (say: Say, type: unknown): string => word(say.t, 'damage', type) ?? '';

function subtitleOf(entry: PackEntry, data: Data, say: Say): string {
  const { t } = say;
  const size = data['size'] === 'medium or small' ? t('stat.mediumOrSmall') : word(t, 'size', data['size']);
  const swarm = word(t, 'size', data['swarm']);
  const type = word(t, 'creature', data['type']);
  const kind = size && type ? t(swarm ? 'stat.swarm' : 'stat.kind', { size, type, swarm: swarm ?? '' }) : joined([size, type]);
  return joined([kind, textOf(entry, say, 'alignment')]);
}

function armorOf(content: Content, data: Data, say: Say): string | null {
  const own = records(data['armorClass']).flatMap((a) => {
    const value = numeric(a['value']);
    const worn = joined(listed(a['armor']).map((id) => content.nameOf(id, say.locale)));
    return value === null ? [] : [worn ? `${value} (${worn})` : String(value)];
  });
  if (own.length > 0) return joined(own, ' / ');
  const ac = numeric(data['ac']);
  if (ac === null) return null;
  const note = textual(data['acNote']);
  return note ? `${ac} (${note})` : String(ac);
}

function speedOf(data: Data, say: Say): string | null {
  const speed = record(data['speed']);
  if (speed === null) return textual(data['speed']);
  const walk = numeric(speed['walk']);
  return joined([
    walk !== null && say.distance(walk),
    ...MOVES.map((move) => {
      const feet = numeric(speed[move]);
      if (feet === null) return null;
      const text = say.t(`stat.speed.${move}`, { distance: say.distance(feet) });
      return move === 'fly' && speed['hover'] === true ? `${text} ${say.t('stat.speed.hover')}` : text;
    }),
  ]);
}

function initiativeOf(data: Data): string | null {
  const own = record(data['initiative']);
  const bonus = numeric(own?.['bonus'] ?? data['init']);
  if (bonus === null) return null;
  const score = numeric(own?.['score']);
  return score === null ? signed(bonus) : `${signed(bonus)} (${score})`;
}

function defencesOf(content: Content, data: Data, say: Say): Line[] {
  const hp = numeric(data['hitPoints'] ?? data['hp']);
  const roll = textual(data['hitPointsRoll'] ?? data['hpDice']);
  return [
    ...line('ac', say.t('fight.ac'), armorOf(content, data, say)),
    ...line('hp', say.t('fight.hp'), hp === null ? null : roll ? `${hp} (${roll})` : String(hp)),
    ...line('speed', say.t('search.fact.speed'), speedOf(data, say)),
    ...line('initiative', say.t('fight.initiative'), initiativeOf(data)),
  ];
}

function abilitiesOf(data: Data): AbilityScore[] {
  const scores = data['abilities'];
  const saves = data['saves'];
  // The first format lists both in the order of the abilities.
  const at = (value: unknown, ability: string, i: number): number | null => numeric(Array.isArray(value) ? value[i] : record(value)?.[ability]);
  return ABILITIES.flatMap((ability, i) => {
    const score = at(scores, ability, i);
    if (score === null) return [];
    const modifier = modifierOf(score);
    return [{ ability, score, modifier, save: at(saves, ability, i) ?? modifier }];
  });
}

function skillsOf(content: Content, data: Data, say: Say): string | null {
  const skills = record(data['skills']);
  if (skills === null) return textual(data['skills']);
  return joined(Object.entries(skills).map(([slug, bonus]) => `${named(content, 'skill', slug, say.locale)} ${signed(numeric(bonus) ?? 0)}`));
}

/** What a pack wrote in words where no type says it. */
export function writtenProtection(entry: PackEntry, say: Say, [name, field]: (typeof DEFENCES)[number]): string | null {
  const data: Data = entry.data ?? {};
  if (listed(data[field]).length > 0) return null;
  return textual(data[name]) ?? (data[field] === undefined && name !== 'immunities' ? textOf(entry, say, name) : null);
}

/** Damage by type, and for immunities the conditions too. */
function protectionOf(content: Content, entry: PackEntry, data: Data, say: Say, pair: (typeof DEFENCES)[number]): string | null {
  const [name, field] = pair;
  const types = listed(data[field]).map((type) => damageName(say, type));
  const conditions = name === 'immunities' ? listed(data['conditionImmunities']).map((slug) => named(content, 'condition', slug, say.locale)) : [];
  return joined([joined(types) || writtenProtection(entry, say, pair), joined(conditions)], '; ');
}

function sensesOf(data: Data, say: Say): string | null {
  const senses = record(data['senses']);
  if (senses === null) return textual(data['senses']);
  const passive = numeric(data['passivePerception']);
  return joined([
    ...SENSES.map((sense) => {
      const feet = numeric(senses[sense]);
      return feet === null ? null : say.t(`stat.sense.${sense}`, { distance: say.distance(feet) });
    }),
    passive !== null && say.t('stat.sense.passive', { n: passive }),
  ]);
}

/** A rating below 1 is written as the manuals write it. */
const FRACTIONS: Readonly<Record<string, string>> = { '0.125': '1/8', '0.25': '1/4', '0.5': '1/2' };

function challengeOf(data: Data, say: Say): string | null {
  const rating = numeric(data['challenge']);
  const cr = rating === null ? textual(data['cr']) : (FRACTIONS[String(rating)] ?? String(rating));
  if (cr === null) return null;
  const xp = numeric(data['xp']);
  const bonus = numeric(data['proficiencyBonus'] ?? data['pb']);
  const more = joined([xp !== null && say.t('stat.xp', { n: xp }), bonus !== null && say.t('stat.proficiency', { bonus: signed(bonus) })]);
  return more ? `${cr} (${more})` : cr;
}

function traitsOf(content: Content, entry: PackEntry, data: Data, say: Say): Line[] {
  return [
    ...line('skills', say.t('stat.skills'), skillsOf(content, data, say)),
    ...DEFENCES.flatMap((pair) => line(pair[0], say.t(`stat.${pair[0]}`), protectionOf(content, entry, data, say, pair))),
    ...line('senses', say.t('stat.senses'), sensesOf(data, say)),
    ...line('languages', say.t('stat.languages'), textOf(entry, say, 'languages')),
    ...line('challenge', say.t('stat.challenge'), challengeOf(data, say)),
  ];
}

const strong = (text: string): Chip => ({ text, strong: true });
const plain = (text: string): Chip => ({ text, strong: false });

function usageText(usage: Data, say: Say): string | null {
  const times = numeric(usage['times']);
  switch (usage['type']) {
    case 'per day': {
      const lair = numeric(usage['timesInLair']);
      return lair === null ? say.t('stat.perDay', { n: times ?? 0 }) : say.t('stat.perDayLair', { n: times ?? 0, lair });
    }
    case 'recharge on roll': {
      const min = numeric(usage['minValue']) ?? 0;
      const faces = Number(/d(\d+)$/.exec(String(usage['dice']))?.[1] ?? min);
      return say.t('stat.recharge', { range: min >= faces ? String(faces) : `${min}–${faces}` });
    }
    case 'recharge after rest':
      return say.t(listed(usage['restTypes']).includes('short') ? 'stat.afterShortRest' : 'stat.afterLongRest');
    case 'at will':
      return say.t('stat.atWill');
    default:
      return null;
  }
}

/** The damage of an attack or a save, a chip for each type. */
export function damageChips(outcome: Data, say: Say): Chip[] {
  return records(outcome['damage']).map((damage) => {
    const amount = `${String(damage['dice'])} ${damageName(say, damage['type'])}`;
    if (damage['conditional'] === 'extra') return plain(say.t('stat.extraDamage', { damage: amount }));
    if (damage['conditional'] === 'instead') return plain(say.t('stat.insteadDamage', { damage: amount }));
    return strong(amount);
  });
}

function conditionChips(content: Content, outcome: Data, say: Say): Chip[] {
  return records(outcome['conditions']).map((inflicted) => {
    const name = named(content, 'condition', inflicted['condition'], say.locale) ?? '';
    const escape = numeric(inflicted['escape']);
    return plain(escape === null ? name : say.t('stat.escape', { name, dc: escape }));
  });
}

function attackChips(content: Content, attack: Data, say: Say): Chip[] {
  const reach = numeric(attack['reach']);
  const range = numeric(attack['range']);
  const long = numeric(attack['longRange']);
  const far = range === null ? null : long === null ? say.distance(range) : `${say.distance(range)} / ${say.distance(long)}`;
  return [
    strong(say.t('stat.toHit', { bonus: signed(numeric(attack['bonus']) ?? 0) })),
    ...(reach === null ? [] : [strong(say.t('stat.reach', { distance: say.distance(reach) }))]),
    ...(far === null ? [] : [strong(say.t('stat.range', { distance: far }))]),
    ...damageChips(attack, say),
    ...conditionChips(content, attack, say),
  ];
}

function saveChips(content: Content, save: Data, say: Say): Chip[] {
  const area = record(save['area']);
  const range = numeric(save['range']);
  return [
    strong(say.t('stat.dc', { dc: numeric(save['dc']) ?? 0, ability: word(say.t, 'ability', save['ability']) ?? '' })),
    ...(area === null ? [] : [strong(say.t(`stat.area.${String(area['shape'])}` as MessageKey, { size: say.distance(numeric(area['size']) ?? 0) }))]),
    ...(range === null ? [] : [strong(say.t('stat.range', { distance: say.distance(range) }))]),
    ...damageChips(save, say),
    ...conditionChips(content, save, say),
    ...(save['half'] === true ? [plain(say.t('stat.half'))] : []),
  ];
}

function chipsOf(content: Content, action: Data, say: Say): Chip[] {
  const usage = record(action['usage']);
  const attack = record(action['attack']);
  const save = record(action['save']);
  const often = usage === null ? null : usageText(usage, say);
  return [...(often === null ? [] : [strong(often)]), ...(attack === null ? [] : attackChips(content, attack, say)), ...(save === null ? [] : saveChips(content, save, say))];
}

/** The spells of a casting, grouped by how often each is cast. */
function spellsOf(content: Content, action: Data, say: Say): Line[] {
  const groups = records(record(action['spellcasting'])?.['spells']).reduce<ReadonlyMap<string, readonly string[]>>((map, known) => {
    const usage = record(known['usage']);
    const often = (usage === null ? null : usageText(usage, say)) ?? '';
    return new Map([...map, [often, [...(map.get(often) ?? []), content.nameOf(String(known['spell']), say.locale)]]]);
  }, new Map());
  return [...groups].map(([often, spells]) => ({ key: often, label: often, value: joined(spells) }));
}

/** The actions of a section: those our format lists, else those the texts of the first format number. */
function actionsOf(content: Content, entry: PackEntry, data: Data, say: Say, { id, first }: (typeof SECTIONS)[number]): Action[] {
  const own = records(data[id]);
  const prefix = own.length > 0 ? id : first;
  const numbered = (): Data[] => {
    const keys = new Set(Object.values(entry.text).flatMap((text) => Object.keys(text ?? {}).flatMap((key) => (key.startsWith(`${first}.`) ? [key.split('.')[1] ?? ''] : []))));
    return [...keys].toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((key) => ({ key }));
  };
  return (own.length > 0 ? own : numbered()).map((action) => {
    const key = String(action['key']);
    return {
      key,
      name: textOf(entry, say, `${prefix}.${key}.name`) ?? key,
      text: textOf(entry, say, `${prefix}.${key}.desc`) ?? '',
      chips: chipsOf(content, action, say),
      spells: spellsOf(content, action, say),
    };
  });
}

function sectionTitle(data: Data, say: Say, id: SectionId): string {
  const title = say.t(`stat.section.${id}`);
  if (id !== 'legendary') return title;
  const uses = record(data['legendaryUses']);
  const n = numeric(uses?.['uses']);
  const lair = numeric(uses?.['inLair']);
  const often = n === null ? textual(data['legendaryUses']) : lair === null ? String(n) : say.t('stat.inLair', { n, lair });
  return often ? `${title} (${often})` : title;
}

/** Null for an entry no pack has, or one that is no monster. */
export function statBlockOf(content: Content, id: string, say: Say): StatBlock | null {
  const entry = content.entry(id);
  if (entry?.kind !== 'monster') return null;
  const data: Data = entry.data ?? {};
  return {
    subtitle: subtitleOf(entry, data, say),
    defences: defencesOf(content, data, say),
    abilities: abilitiesOf(data),
    traits: traitsOf(content, entry, data, say),
    sections: SECTIONS.flatMap((section) => {
      const actions = actionsOf(content, entry, data, say, section);
      return actions.length === 0 ? [] : [{ id: section.id, title: sectionTitle(data, say, section.id), actions }];
    }),
  };
}
