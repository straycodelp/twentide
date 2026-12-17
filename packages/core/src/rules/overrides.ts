// The DM's overrides on a derived sheet: a fixed value replaces what the derivation gives without active
// effects, and the active effects still add on top.
import type { AbilityKey, DerivedSheet, RulesWarning } from './types.ts';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const PLAIN_KEYS = ['ac', 'hpMax', 'speed', 'initiative', 'proficiency', 'spellDc', 'spellAttack'] as const;

/** `ac`, `save.dex`, `ability.str`, `skill.<content id>`... */
export function isOverrideKey(key: string): boolean {
  if ((PLAIN_KEYS as readonly string[]).includes(key)) return true;
  const [kind, rest] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
  if (kind === 'ability' || kind === 'save') return (ABILITIES as readonly string[]).includes(rest);
  return kind === 'skill' && rest.length > 0 && rest.length <= 200;
}

/** The lowest and highest a forced value may be. */
export function overrideRange(key: string): { readonly min: number, readonly max: number } {
  if (key.startsWith('ability.')) return { min: 1, max: 30 };
  if (key === 'hpMax') return { min: 1, max: 10_000 };
  if (key === 'speed') return { min: 0, max: 1_000 };
  if (key === 'proficiency') return { min: 0, max: 20 };
  if (key === 'ac' || key === 'spellDc') return { min: 0, max: 100 };
  return { min: -100, max: 100 };
}

type Sheet = Omit<DerivedSheet, 'overridden'>;

/** The number of `sheet` that `key` forces, or null when the sheet has none (a skill it lacks, no spellcasting). */
export function valueOf(sheet: Sheet, key: string): number | null {
  switch (key) {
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
    case 'spellDc':
      return sheet.spellcasting[0]?.saveDc ?? null;
    case 'spellAttack':
      return sheet.spellcasting[0]?.attackBonus ?? null;
  }
  const dot = key.indexOf('.');
  const [kind, rest] = [key.slice(0, dot), key.slice(dot + 1)];
  if (kind === 'ability') return sheet.abilities[rest as AbilityKey].score;
  if (kind === 'save') return sheet.saves[rest as AbilityKey].bonus;
  if (kind === 'skill') return sheet.skills.find((s) => s.id === rest)?.bonus ?? null;
  return null;
}

/** `sheet` with the number of `key` shown as `shown`; `plain` and `full` give each caster its own effects. */
function shownWith(sheet: Sheet, key: string, value: number, plain: Sheet, full: Sheet): Sheet {
  const shown = value + ((valueOf(full, key) ?? 0) - (valueOf(plain, key) ?? 0));
  switch (key) {
    case 'ac':
      return { ...sheet, armorClass: shown };
    case 'hpMax':
      return { ...sheet, hitPoints: { ...sheet.hitPoints, max: shown } };
    case 'speed':
      return { ...sheet, speed: shown };
    case 'initiative':
      return { ...sheet, initiative: shown };
    case 'spellDc':
    case 'spellAttack': {
      const field = key === 'spellDc' ? 'saveDc' : 'attackBonus';
      return {
        ...sheet,
        spellcasting: sheet.spellcasting.map((c, i) => ({ ...c, [field]: value + c[field] - (plain.spellcasting[i]?.[field] ?? c[field]) })),
      };
    }
  }
  const dot = key.indexOf('.');
  const [kind, rest] = [key.slice(0, dot), key.slice(dot + 1)];
  if (kind === 'save') {
    const ability = rest as AbilityKey;
    return { ...sheet, saves: { ...sheet.saves, [ability]: { ...sheet.saves[ability], bonus: shown } } };
  }
  if (kind === 'skill') {
    const before = sheet.skills.find((s) => s.id === rest)?.bonus ?? shown;
    const perception = rest.endsWith('/perception') ? { passivePerception: sheet.passivePerception + shown - before } : {};
    return { ...sheet, ...perception, skills: sheet.skills.map((s) => (s.id === rest ? { ...s, bonus: shown } : s)) };
  }
  return sheet;
}

const FLOWS = (key: string): boolean => key.startsWith('ability.') || key === 'proficiency';

/**
 * The sheet with the overrides applied. `full` is derived with everything, the abilities and the proficiency bonus
 * already forced in the engine; `plain` without active effects; `unforced` also without the forced values that flow.
 */
export function withOverrides(
  full: Sheet,
  plain: Sheet,
  unforced: Sheet,
  overrides: readonly (readonly [string, { readonly value: number, readonly computed: number }])[],
): DerivedSheet {
  let sheet = full;
  const overridden: Record<string, { value: number, computed: number }> = {};
  const stale: RulesWarning[] = [];
  for (const [key, o] of overrides) {
    const computed = valueOf(FLOWS(key) ? unforced : plain, key);
    if (computed === null) continue;
    if (!FLOWS(key)) sheet = shownWith(sheet, key, o.value, plain, full);
    overridden[key] = { value: o.value, computed };
    if (computed !== o.computed) stale.push({ code: 'overrideStale', params: { key, was: o.computed, now: computed } });
  }
  return { ...sheet, overridden, warnings: [...sheet.warnings, ...stale] };
}
