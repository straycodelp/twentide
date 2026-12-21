import { describe, expect, it } from 'vitest';
import type { Character, CharacterSummary, DerivedSheet } from '@twentide/core';
import { characterVitals, summaryVitals } from '../src/shared/vitals.ts';

const character = (hp: object) => ({ hp: { damage: 0, temp: 0, bonusMax: 0, ...hp }, conditions: { 'srd52:condition/prone': {} } }) as unknown as Character;
const sheet = { hitPoints: { max: 30 }, armorClass: 17 } as unknown as DerivedSheet;

describe('the numbers of a character in the order', () => {
  it('counts the hit points left of the maximum with its bonus, and the temporary ones apart', () => {
    expect(characterVitals(character({ damage: 12, temp: 5, bonusMax: 10 }), sheet)).toEqual({ ac: 17, hp: { left: 28, max: 40, temp: 5 }, conditions: ['srd52:condition/prone'] });
  });

  it('never goes below zero', () => {
    expect(characterVitals(character({ damage: 45 }), sheet).hp).toEqual({ left: 0, max: 30, temp: 0 });
  });

  it('keeps the conditions when the sheet cannot be derived', () => {
    expect(characterVitals(character({}), null)).toEqual({ conditions: ['srd52:condition/prone'] });
  });

  it('shows of another player only what the summary holds', () => {
    const base = { id: 'chr_a', name: 'Brin' } as unknown as CharacterSummary;
    expect(summaryVitals({ ...base, hp: { current: 9, max: 20, temp: 0 }, ac: 14, conditions: [] })).toEqual({ ac: 14, hp: { left: 9, max: 20, temp: 0 }, conditions: [] });
    expect(summaryVitals(base)).toEqual({});
  });
});
