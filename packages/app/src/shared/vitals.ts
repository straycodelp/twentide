// What the order of a fight shows of a character: armor class, hit points left, conditions and effects.
import { lifeOf, type Character, type CharacterSummary, type DerivedSheet, type Life } from '@twentide/core';

export interface Vitals {
  readonly ac?: number
  readonly hp?: { readonly left: number, readonly max: number, readonly temp: number }
  /** At 0 hit points, or dead. */
  readonly life?: Life
  readonly conditions?: readonly string[]
  /** The spells and other effects on it. */
  readonly effects?: CharacterSummary['effects']
}

/** Of a character known whole; without a sheet, the conditions alone. */
export function characterVitals(character: Character, sheet: DerivedSheet | null): Vitals {
  const conditions = Object.keys(character.conditions);
  const effects = effectSources(character.effects);
  if (!sheet) return { conditions, effects };
  const max = sheet.hitPoints.max + character.hp.bonusMax;
  const life = lifeOf(character, max);
  return { ac: sheet.armorClass, hp: { left: Math.max(0, max - character.hp.damage), max, temp: character.hp.temp }, ...(life && { life }), conditions, effects };
}

/** Of another player's character: what the table sends of it, and nothing for what it does not. */
export function summaryVitals({ ac, hp, life, conditions, effects }: CharacterSummary): Vitals {
  return {
    ...(ac === undefined ? {} : { ac }),
    ...(hp === undefined ? {} : { hp: { left: hp.current, max: hp.max, temp: hp.temp } }),
    ...(life === undefined ? {} : { life }),
    ...(conditions === undefined ? {} : { conditions }),
    ...(effects === undefined ? {} : { effects }),
  };
}

/** The effects of a character known whole, in the shape the table sends another player's. */
export const effectSources = (effects: Character['effects']): NonNullable<CharacterSummary['effects']> =>
  Object.values(effects).map(({ source }) => (source.kind === 'custom' ? { entry: null, name: source.name } : { entry: source.entry, name: null }));

/** What else is on a character: forms of a feature, spells held by someone else, rulings; each name once. */
export const effectNames = (effects: NonNullable<CharacterSummary['effects']>, nameOf: (id: string) => string): string[] => [
  ...new Set(effects.map((e) => e.name ?? (e.entry === null ? '' : nameOf(e.entry)))),
];
