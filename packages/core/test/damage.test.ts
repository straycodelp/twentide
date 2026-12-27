import { describe, expect, it } from 'vitest';
import { damageTaken, type Defences } from '../src/index.ts';

const none: Defences = { resistance: [], immunity: [], vulnerability: [] };
const total = (parts: Parameters<typeof damageTaken>[0], defences: Partial<Defences> = {}, half = false): number => damageTaken(parts, { ...none, ...defences }, half).total;

describe('the damage a creature takes', () => {
  it('counts each type against its own defences', () => {
    const { total: taken, parts } = damageTaken([{ amount: 11, type: 'slashing' }, { amount: 7, type: 'poison' }], { ...none, resistance: ['poison'] }, false);
    expect(taken).toBe(14);
    expect(parts).toEqual([
      { type: 'slashing', amount: 11, dealt: 11, applied: [] },
      { type: 'poison', amount: 7, dealt: 3, applied: ['resistance'] },
    ]);
  });

  it('halves for a save first, then for the resistance', () => {
    expect(total([{ amount: 42, type: 'poison' }], { resistance: ['poison'] }, true)).toBe(10);
    expect(total([{ amount: 43, type: 'poison' }], { vulnerability: ['poison'] }, true)).toBe(42);
  });

  it('is nothing for an immunity, and resistance comes before vulnerability', () => {
    expect(total([{ amount: 9, type: 'fire' }], { immunity: ['fire'], vulnerability: ['fire'] })).toBe(0);
    expect(total([{ amount: 9, type: 'fire' }], { resistance: ['fire'], vulnerability: ['fire'] })).toBe(8);
  });

  it('halves the whole, not each type rounded down on its own', () => {
    expect(total([{ amount: 11, type: 'slashing' }, { amount: 7, type: 'poison' }], {}, true)).toBe(9);
    expect(total([{ amount: 3, type: 'slashing' }, { amount: 3, type: 'fire' }, { amount: 3, type: 'cold' }], {}, true)).toBe(4);
  });

  it('leaves an amount with no type as it is', () => {
    expect(total([{ amount: 18, type: null }], { resistance: ['fire'] })).toBe(18);
    expect(total([{ amount: 5, type: null }], {}, true)).toBe(2);
  });

  it('says which defences apply before any amount is typed', () => {
    expect(damageTaken([{ amount: 0, type: 'fire' }], { ...none, immunity: ['fire'] }, false).parts[0]?.applied).toEqual(['immunity']);
  });
});
