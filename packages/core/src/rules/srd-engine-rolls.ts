// What gives advantage or disadvantage on a roll of the sheet: the engine says which advantages are in force, and only that
// the armor worn hinders Stealth.
import type { Character, DerivedSheet as EngineSheet, PackIndex } from 'srd-rules-engine';
import type { RollSource } from './types.ts';

const STEALTH = 'stealth';

const advantages = (sources: readonly string[]): RollSource[] => [...new Set(sources)].map((source) => ({ mode: 'advantage', source }));

export const initiativeRolls = (sheet: EngineSheet): RollSource[] => advantages(sheet.rollAdvantages.filter((r) => r.on === 'initiative').map((r) => r.source));

/** The armor and shields worn that hinder Stealth. */
const noisy = (character: Character, index: PackIndex): RollSource[] =>
  character.inventory
    .filter((i) => i.equipped && (index.get(i.itemId)?.data['armor'] as { readonly stealthDisadvantage?: boolean } | undefined)?.stealthDisadvantage === true)
    .map((i) => ({ mode: 'disadvantage', source: i.itemId }));

export function skillRolls(sheet: EngineSheet, skill: string, character: Character, index: PackIndex): RollSource[] {
  const slug = skill.slice(skill.indexOf('/') + 1);
  return [
    ...advantages(sheet.rollAdvantages.filter((r) => r.on === 'skill' && (r.skill === undefined || r.skill === slug)).map((r) => r.source)),
    ...(slug === STEALTH && sheet.armorClass.stealthDisadvantage ? noisy(character, index) : []),
  ];
}
