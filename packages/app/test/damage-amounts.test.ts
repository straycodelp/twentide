import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT, NO_PARTS, partsFor, takenOf } from '../src/dm/damage-amounts.ts';

const none = { resistance: [], immunity: [], vulnerability: [] };

describe('the amounts of the damage panel', () => {
  it('propose nothing until something right is typed, and an empty part counts for nothing beside one that is', () => {
    expect(takenOf(NO_PARTS, none, false).common).toBeNull();
    expect(takenOf([{ amount: '11', type: 'slashing' }, { amount: '', type: 'poison' }], none, false).common).toBe(11);
    expect(takenOf([{ amount: '11', type: 'slashing' }, { amount: '-1', type: 'poison' }], none, false).common).toBeNull();
    expect(takenOf([{ amount: '0', type: null }], none, false).common).toBe(0);
  });

  it('never propose more than a command takes', () => {
    expect(takenOf([{ amount: String(MAX_AMOUNT), type: 'fire' }], { ...none, vulnerability: ['fire'] }, false).common).toBe(MAX_AMOUNT);
  });

  it('keep the first amount when an attack gives the types, or takes them off', () => {
    expect(partsFor(['slashing', 'poison'], [{ amount: '18', type: null }])).toEqual([{ amount: '18', type: 'slashing' }, { amount: '', type: 'poison' }]);
    expect(partsFor([], [{ amount: '11', type: 'slashing' }, { amount: '7', type: 'poison' }])).toEqual([{ amount: '11', type: null }]);
  });
});
