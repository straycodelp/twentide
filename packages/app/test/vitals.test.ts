import { describe, expect, it } from 'vitest';
import type { Character, CharacterSummary, DerivedSheet } from '@twentide/core';
import { characterVitals, effectNames, summaryVitals } from '../src/shared/vitals.ts';

const character = (hp: object) => ({ hp: { damage: 0, temp: 0, bonusMax: 0, ...hp }, deathSaves: { successes: 0, failures: 0 }, conditions: { 'srd52:condition/prone': {} }, effects: {} }) as unknown as Character;
const sheet = { hitPoints: { max: 30 }, armorClass: 17 } as unknown as DerivedSheet;

describe('the numbers of a character in the order', () => {
  it('counts the hit points left of the maximum with its bonus, and the temporary ones apart', () => {
    expect(characterVitals(character({ damage: 12, temp: 5, bonusMax: 10 }), sheet)).toEqual({ ac: 17, hp: { left: 28, max: 40, temp: 5 }, conditions: ['srd52:condition/prone'], effects: [] });
  });

  it('never goes below zero', () => {
    expect(characterVitals(character({ damage: 45 }), sheet).hp).toEqual({ left: 0, max: 30, temp: 0 });
  });

  it('says whether who is at zero is dying, stable or dead, and nothing of who is up', () => {
    const down = (successes: number, failures: number) => ({ ...character({ damage: 30 }), deathSaves: { successes, failures } }) as Character;
    expect(characterVitals(down(2, 2), sheet).life).toBe('dying');
    expect(characterVitals(down(3, 1), sheet).life).toBe('stable');
    expect(characterVitals(down(0, 3), sheet).life).toBe('dead');
    expect(characterVitals(character({ damage: 29 }), sheet).life).toBeUndefined();
  });

  it('keeps the conditions when the sheet cannot be derived', () => {
    expect(characterVitals(character({}), null)).toEqual({ conditions: ['srd52:condition/prone'], effects: [] });
  });

  it('names the effects, of a character known whole and of another player, each once', () => {
    const effects = { a: { source: { kind: 'entry', entry: 'srd52:spell/bless' } }, b: { source: { kind: 'entry', entry: 'srd52:spell/bless' } }, c: { source: { kind: 'custom', name: 'Hexed' } } };
    const sources = characterVitals({ ...character({}), effects } as unknown as Character, sheet).effects ?? [];
    expect(summaryVitals({ effects: sources } as unknown as CharacterSummary).effects).toEqual(sources);
    expect(effectNames(sources, () => 'Bless')).toEqual(['Bless', 'Hexed']);
  });

  it('shows of another player only what the summary holds', () => {
    const base = { id: 'chr_a', name: 'Brin' } as unknown as CharacterSummary;
    expect(summaryVitals({ ...base, hp: { current: 9, max: 20, temp: 0 }, ac: 14, conditions: [] })).toEqual({ ac: 14, hp: { left: 9, max: 20, temp: 0 }, conditions: [] });
    expect(summaryVitals({ ...base, hp: { current: 0, max: 20, temp: 0 }, life: 'stable' }).life).toBe('stable');
    expect(summaryVitals(base)).toEqual({});
  });
});
