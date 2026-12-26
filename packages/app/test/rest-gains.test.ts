import { describe, expect, it } from 'vitest';
import type { Character, DerivedSheet } from '@twentide/core';
import { restGains } from '../src/shared/rest-gains.ts';

const character = {
  hp: { damage: 9, temp: 0, bonusMax: 0 }, exhaustion: 2, hitDice: { used: { d6: 3 } }, slots: { used: { 1: 2 }, pactUsed: 1 }, resources: {}, inventory: {}, classes: [], effects: {},
} as unknown as Character;
const sheet = { hitPoints: { max: 37, hitDice: { d6: 5 } }, spellSlots: [4, 3], pactSlots: { level: 3, count: 2 }, shortRestSlots: 'pact', resources: [] } as unknown as DerivedSheet;

describe('what a rest gives back', () => {
  it('is everything after a long one, and one level of exhaustion', () => {
    expect(restGains(character, sheet, 'longRest')).toEqual([
      { what: 'hp', from: 28, to: 37 },
      { what: 'slots', level: 1, count: 2 },
      { what: 'pact', level: 3, count: 1 },
      { what: 'hitDice', die: 'd6', count: 3 },
      { what: 'exhaustion', from: 2, to: 1 },
    ]);
  });

  it('is the Pact slots after a short one', () => {
    expect(restGains(character, sheet, 'shortRest')).toEqual([{ what: 'pact', level: 3, count: 1 }]);
  });
});
