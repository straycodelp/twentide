// The DM's overrides on a derived sheet: a fixed value replaces what the derivation gives without active
// effects, and the active effects still add on top. Every number the sheet shows has a key.
import { byLiveKey, counterAmong } from './stored-ids.ts';
import type { AbilityKey, AttackSheet, ContentId, DamageSheet, DerivedSheet, ProficiencyLevel, RulesWarning, SpellcastingSheet } from './types.ts';

const ABILITIES: readonly string[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const HIT_DICE: readonly string[] = ['d6', 'd8', 'd10', 'd12'];
const PLAIN_KEYS: readonly string[] = [
  'ac', 'hpMax', 'speed', 'initiative', 'proficiency', 'passivePerception', 'attunement', 'pactSlots',
  // Every casting class at once: the keys of the first builds. A class's own key comes after and wins.
  'spellDc', 'spellAttack',
];
/** The keys of every casting class at once: read as before, but only ever taken away now. */
export const isWholeCastingKey = (key: string): boolean => key === 'spellDc' || key === 'spellAttack';

/** A skill's proficiency levels, in the order a forced `skillLevel` value counts them. */
export const PROFICIENCY_LEVELS: readonly ProficiencyLevel[] = ['none', 'half', 'proficient', 'expertise'];

/** What a proficiency level adds to a check; half rounds down, as the 2024 rules do. */
export function levelBonus(level: ProficiencyLevel, proficiencyBonus: number): number {
  switch (level) {
    case 'none':
      return 0;
    case 'half':
      return Math.floor(proficiencyBonus / 2);
    case 'proficient':
      return proficiencyBonus;
    case 'expertise':
      return 2 * proficiencyBonus;
  }
}

/** Kinds whose key ends in a content id. */
const ID_KINDS: readonly string[] = ['skill', 'skillLevel', 'spellDc', 'spellAttack', 'attackBonus', 'attackDamage', 'resource'];
const MAX_ID = 200;
/** The unarmed strike has no entry: its attack keys use this word, which no content id can be. */
const UNARMED = 'unarmed';

/** The keys of the numbers that take an id, as the screens build them. */
export const overrideKeys = {
  /** A skill's proficiency level, by its index in `PROFICIENCY_LEVELS`. */
  skillLevel: (skill: ContentId): string => `skillLevel.${skill}`,
  spellDc: (cls: ContentId): string => `spellDc.${cls}`,
  spellAttack: (cls: ContentId): string => `spellAttack.${cls}`,
  attackBonus: (source: ContentId | null): string => `attackBonus.${source ?? UNARMED}`,
  attackDamage: (source: ContentId | null): string => `attackDamage.${source ?? UNARMED}`,
  slots: (level: number): string => `slots.${level}`,
  resource: (id: string): string => `resource.${id}`,
  hitDice: (die: string): string => `hitDice.${die}`,
};

/** The kind of a key and what follows its first dot, or null for a key without one. */
function partsOf(key: string): readonly [string, string | null] {
  const dot = key.indexOf('.');
  return dot < 0 ? [key, null] : [key.slice(0, dot), key.slice(dot + 1)];
}

/** `ac`, `save.dex`, `skill.<content id>`, `attackBonus.<content id>`, `slots.3`... */
export function isOverrideKey(key: string): boolean {
  const [kind, rest] = partsOf(key);
  if (rest === null) return PLAIN_KEYS.includes(kind);
  if (kind === 'ability' || kind === 'save') return ABILITIES.includes(rest);
  if (kind === 'slots') return /^[1-9]$/.test(rest);
  if (kind === 'hitDice') return HIT_DICE.includes(rest);
  return ID_KINDS.includes(kind) && rest.length > 0 && rest.length <= MAX_ID;
}

/** What reads the ids in a key through the packs' aliases. */
export interface KeyIds {
  resolve(id: ContentId): ContentId | null;
  counter(id: string): string;
}

/** Kinds whose id is a content id; a resource's is a counter's. */
const CONTENT_KINDS: readonly string[] = ['skill', 'skillLevel', 'spellDc', 'spellAttack', 'attackBonus', 'attackDamage'];

/** The key with its content id resolved through the packs' aliases; unchanged when nothing resolves it. */
export function resolveKey(key: string, ids: KeyIds): string {
  const [kind, rest] = partsOf(key);
  if (kind === 'resource' && rest !== null) return overrideKeys.resource(ids.counter(rest));
  if (rest === null || rest === UNARMED || !CONTENT_KINDS.includes(kind)) return key;
  const live = ids.resolve(rest);
  return live === null ? key : `${kind}.${live}`;
}

/** The overrides by resolved key; where an old key and a live one meet, the live one wins. */
export const resolveOverrides = <T>(overrides: Readonly<Record<string, T>>, ids: KeyIds): Record<string, T> => byLiveKey(overrides, (key) => resolveKey(key, ids));

const RESOURCE = 'resource.';

/** A resolved key as the number of a character with the counters `has`. */
export const keyOn = (key: string, has: readonly { readonly id: string }[]): string =>
  key.startsWith(RESOURCE) ? overrideKeys.resource(counterAmong(key.slice(RESOURCE.length), has)) : key;

/** Resolved overrides by the counters the character has. */
export const overridesOn = <T>(overrides: Readonly<Record<string, T>>, has: readonly { readonly id: string }[]): Record<string, T> => byLiveKey(overrides, (key) => keyOn(key, has));

interface Range {
  readonly min: number
  readonly max: number
}

const RANGES: Readonly<Record<string, Range>> = {
  ability: { min: 1, max: 30 },
  hpMax: { min: 1, max: 10_000 },
  speed: { min: 0, max: 1_000 },
  proficiency: { min: 0, max: 20 },
  skillLevel: { min: 0, max: PROFICIENCY_LEVELS.length - 1 },
  ac: { min: 0, max: 100 },
  spellDc: { min: 0, max: 100 },
  passivePerception: { min: 0, max: 100 },
  attunement: { min: 0, max: 20 },
  pactSlots: { min: 0, max: 20 },
  slots: { min: 0, max: 20 },
  resource: { min: 0, max: 1_000 },
  hitDice: { min: 0, max: 40 },
};
const BONUS: Range = { min: -100, max: 100 };

/** The lowest and highest a forced value may be. */
export function overrideRange(key: string): Range {
  const [kind] = partsOf(key);
  return Object.hasOwn(RANGES, kind) ? (RANGES[kind] as Range) : BONUS;
}

type Sheet = Omit<DerivedSheet, 'overridden'>;

/** The class's casting, or the first one for the keys of every class. */
const casterOf = (sheet: Sheet, cls: string | null): SpellcastingSheet | undefined =>
  cls === null ? sheet.spellcasting[0] : sheet.spellcasting.find((c) => c.class === cls);

const attacksOf = (sheet: Sheet, source: string): AttackSheet[] => sheet.attacks.filter((a) => (a.source ?? UNARMED) === source);

const damageOf = (a: AttackSheet): DamageSheet | null => a.damage ?? a.twoHandedDamage;

/** The number of `sheet` that `key` forces, or null when the sheet has none (a skill it lacks, no spellcasting). */
export function valueOf(sheet: Sheet, key: string): number | null {
  const [kind, rest] = partsOf(key);
  switch (kind) {
    case 'ac':
      return sheet.armorClass;
    case 'hpMax':
      return sheet.hitPoints.max;
    case 'speed':
      return sheet.speed;
    case 'initiative':
      return sheet.initiative;
    case 'proficiency':
      return sheet.proficiencyBonus;
    case 'passivePerception':
      return sheet.passivePerception;
    case 'attunement':
      return sheet.attunement.max;
    case 'pactSlots':
      return sheet.pactSlots?.count ?? null;
    case 'spellDc':
      return casterOf(sheet, rest)?.saveDc ?? null;
    case 'spellAttack':
      return casterOf(sheet, rest)?.attackBonus ?? null;
  }
  if (rest === null) return null;
  switch (kind) {
    case 'ability':
      return sheet.abilities[rest as AbilityKey].score;
    case 'save':
      return sheet.saves[rest as AbilityKey].bonus;
    case 'skill':
      return sheet.skills.find((s) => s.id === rest)?.bonus ?? null;
    case 'skillLevel': {
      const skill = sheet.skills.find((s) => s.id === rest);
      return skill ? PROFICIENCY_LEVELS.indexOf(skill.level) : null;
    }
    case 'attackBonus':
      return attacksOf(sheet, rest)[0]?.attackBonus ?? null;
    case 'attackDamage': {
      const damage = attacksOf(sheet, rest).map(damageOf).find((d) => d !== null);
      return damage?.bonus ?? null;
    }
    case 'slots':
      return sheet.spellSlots[Number(rest) - 1] ?? 0;
    case 'resource':
      return sheet.resources.find((r) => r.id === rest)?.max ?? null;
    case 'hitDice':
      return Object.hasOwn(sheet.hitPoints.hitDice, rest) ? (sheet.hitPoints.hitDice[rest] as number) : null;
  }
  return null;
}

/** The attunement warning counted against the maximum the sheet shows. */
function attunementWarnings(sheet: Sheet, max: number): RulesWarning[] {
  const others = sheet.warnings.filter((w) => w.code !== 'attunementTooMany');
  const count = sheet.attunement.used;
  return count > max ? [...others, { code: 'attunementTooMany', params: { count, max } }] : others;
}

const shifted = (d: DamageSheet | null, by: number): DamageSheet | null => (d ? { ...d, bonus: d.bonus + by } : null);

/** `sheet` with a casting class's number, or every class's, shown as `value` plus that class's active effects. */
function castingWith(sheet: Sheet, key: string, value: number, plain: Sheet, full: Sheet): Sheet {
  const [kind, cls] = partsOf(key);
  const field = kind === 'spellDc' ? 'saveDc' : 'attackBonus';
  const effectsOn = (c: SpellcastingSheet): number =>
    (full.spellcasting.find((x) => x.class === c.class)?.[field] ?? c[field]) - (plain.spellcasting.find((x) => x.class === c.class)?.[field] ?? c[field]);
  return {
    ...sheet,
    spellcasting: sheet.spellcasting.map((c) => (cls === null || c.class === cls ? { ...c, [field]: value + effectsOn(c) } : c)),
  };
}

/** `sheet` with a skill at the level of index `value`: its bonus moves by what the two levels add, and passive Perception with it. */
function levelWith(sheet: Sheet, skill: string, value: number): Sheet {
  const level = PROFICIENCY_LEVELS[value];
  const before = sheet.skills.find((s) => s.id === skill);
  if (level === undefined || !before) return sheet;
  const by = levelBonus(level, sheet.proficiencyBonus) - levelBonus(before.level, sheet.proficiencyBonus);
  const proficient = level === 'proficient' || level === 'expertise';
  const perception = skill.endsWith('/perception') ? { passivePerception: sheet.passivePerception + by } : {};
  return { ...sheet, ...perception, skills: sheet.skills.map((s) => (s.id === skill ? { ...s, level, proficient, bonus: s.bonus + by } : s)) };
}

/** `sheet` with the number of `key` shown as `value` plus what the active effects add to it (`armor`, for the armor class). */
function shownWith(sheet: Sheet, key: string, value: number, plain: Sheet, full: Sheet, armor: number): Sheet {
  const [kind, rest] = partsOf(key);
  if (kind === 'spellDc' || kind === 'spellAttack') return castingWith(sheet, key, value, plain, full);
  if (kind === 'skillLevel') return rest === null ? sheet : levelWith(sheet, rest, value);
  const shown = value + ((valueOf(full, key) ?? 0) - (valueOf(plain, key) ?? 0));
  // What the forced value moves the number by, for the numbers several lines share (an attack and its off-hand).
  const by = value - (valueOf(plain, key) ?? value);
  switch (kind) {
    case 'ac':
      return { ...sheet, armorClass: value + armor };
    case 'hpMax':
      return { ...sheet, hitPoints: { ...sheet.hitPoints, max: shown } };
    case 'speed':
      return { ...sheet, speed: shown };
    case 'initiative':
      return { ...sheet, initiative: shown };
    case 'passivePerception':
      return { ...sheet, passivePerception: shown };
    case 'attunement':
      return { ...sheet, attunement: { ...sheet.attunement, max: shown }, warnings: attunementWarnings(sheet, shown) };
    case 'pactSlots':
      return sheet.pactSlots ? { ...sheet, pactSlots: { ...sheet.pactSlots, count: shown } } : sheet;
  }
  if (rest === null) return sheet;
  switch (kind) {
    case 'save': {
      const ability = rest as AbilityKey;
      return { ...sheet, saves: { ...sheet.saves, [ability]: { ...sheet.saves[ability], bonus: shown } } };
    }
    case 'skill': {
      const before = sheet.skills.find((s) => s.id === rest)?.bonus ?? shown;
      const perception = rest.endsWith('/perception') ? { passivePerception: sheet.passivePerception + shown - before } : {};
      return { ...sheet, ...perception, skills: sheet.skills.map((s) => (s.id === rest ? { ...s, bonus: shown } : s)) };
    }
    case 'attackBonus':
      return { ...sheet, attacks: sheet.attacks.map((a) => ((a.source ?? UNARMED) === rest ? { ...a, attackBonus: a.attackBonus + by } : a)) };
    case 'attackDamage':
      return {
        ...sheet,
        attacks: sheet.attacks.map((a) => ((a.source ?? UNARMED) === rest ? { ...a, damage: shifted(a.damage, by), twoHandedDamage: shifted(a.twoHandedDamage, by) } : a)),
      };
    case 'slots': {
      const level = Number(rest);
      const slots = Array.from({ length: Math.max(sheet.spellSlots.length, level) }, (_, i) => sheet.spellSlots[i] ?? 0);
      return { ...sheet, spellSlots: slots.map((n, i) => (i === level - 1 ? shown : n)) };
    }
    case 'resource':
      return { ...sheet, resources: sheet.resources.map((r) => (r.id === rest ? { ...r, max: shown } : r)) };
    case 'hitDice':
      return { ...sheet, hitPoints: { ...sheet.hitPoints, hitDice: { ...sheet.hitPoints.hitDice, [rest]: shown } } };
  }
  return sheet;
}

const FLOWS = (key: string): boolean => key.startsWith('ability.') || key === 'proficiency';

/** Keys applied before others they overlap: a skill's level before a forced bonus of the skill. */
const EARLY = (key: string): boolean => key.startsWith('skillLevel.');
/** Keys applied after others they overlap: passive Perception after the skill, a class's casting after every class's. */
const LATE = (key: string): boolean => key === 'passivePerception' || key.startsWith('spellDc.') || key.startsWith('spellAttack.');
const MIDDLE = (key: string): boolean => !EARLY(key) && !LATE(key);

/**
 * The sheet with the overrides applied. `full` is derived with everything, the abilities and the proficiency bonus
 * already forced in the engine; `plain` without active effects; `unforced` also without the forced values that flow.
 * `armor` is what the active effects add to the armor class: a base they bring loses to a forced one.
 */
export function withOverrides(
  full: Sheet,
  plain: Sheet,
  unforced: Sheet,
  overrides: readonly (readonly [string, { readonly value: number, readonly computed: number }])[],
  armor: number,
): DerivedSheet {
  let sheet = full;
  const overridden: Record<string, { value: number, computed: number }> = {};
  const stale: RulesWarning[] = [];
  const ordered = [...overrides.filter(([key]) => EARLY(key)), ...overrides.filter(([key]) => MIDDLE(key)), ...overrides.filter(([key]) => LATE(key))];
  for (const [key, o] of ordered) {
    const computed = valueOf(FLOWS(key) ? unforced : plain, key);
    if (computed === null) continue;
    if (!FLOWS(key)) sheet = shownWith(sheet, key, o.value, plain, full, armor);
    overridden[key] = { value: o.value, computed };
    if (computed !== o.computed) stale.push({ code: 'overrideStale', params: { key, was: o.computed, now: computed } });
  }
  return { ...sheet, overridden, warnings: [...sheet.warnings, ...stale] };
}
