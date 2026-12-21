// What the order of a fight shows of a character: armor class, hit points left and conditions.
import { lifeOf, type Character, type CharacterSummary, type DerivedSheet, type Life } from '@twentide/core';

export interface Vitals {
  readonly ac?: number
  readonly hp?: { readonly left: number, readonly max: number, readonly temp: number }
  /** At 0 hit points, or dead. */
  readonly life?: Life
  readonly conditions?: readonly string[]
}

/** Of a character known whole; without a sheet, the conditions alone. */
export function characterVitals(character: Character, sheet: DerivedSheet | null): Vitals {
  const conditions = Object.keys(character.conditions);
  if (!sheet) return { conditions };
  const max = sheet.hitPoints.max + character.hp.bonusMax;
  const life = lifeOf(character, max);
  return { ac: sheet.armorClass, hp: { left: Math.max(0, max - character.hp.damage), max, temp: character.hp.temp }, ...(life && { life }), conditions };
}

/** Of another player's character: what the table sends of it, and nothing for what it does not. */
export function summaryVitals({ ac, hp, life, conditions }: CharacterSummary): Vitals {
  return {
    ...(ac === undefined ? {} : { ac }),
    ...(hp === undefined ? {} : { hp: { left: hp.current, max: hp.max, temp: hp.temp } }),
    ...(life === undefined ? {} : { life }),
    ...(conditions === undefined ? {} : { conditions }),
  };
}
