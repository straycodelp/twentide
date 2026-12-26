import { describe, expect, it } from 'vitest';
import type { Character, DerivedSheet } from '@twentide/core';
import { levelsOf, recoveryOf } from '../src/shared/slot-recovery.ts';

const FEATURE = 'srd52:feature/wizard-arcane-recovery';
const wizard = (levels: number, used: Record<string, number>): Character => ({ classes: [{ class: 'srd52:class/wizard', levels }], slots: { used, pactUsed: 0 } }) as unknown as Character;
const sheet = (spellSlots: number[]): DerivedSheet => ({ spellSlots }) as unknown as DerivedSheet;

describe('the slots Arcane Recovery gives back', () => {
  it('are up to half the wizard level, rounded up', () => {
    expect(recoveryOf(wizard(4, {}), sheet([4, 3]), FEATURE)?.budget).toBe(2);
    expect(recoveryOf(wizard(5, {}), sheet([4, 3, 2]), FEATURE)?.budget).toBe(3);
  });

  it('are among those expended, below level 6', () => {
    expect(recoveryOf(wizard(12, { 1: 2, 3: 1, 6: 1 }), sheet([4, 3, 3, 3, 2, 1]), FEATURE)?.spent).toEqual([{ level: 1, count: 2 }, { level: 3, count: 1 }]);
  });

  it('are none for another feature', () => {
    expect(recoveryOf(wizard(5, { 1: 2 }), sheet([4]), 'srd52:feature/fighter-second-wind')).toBeNull();
  });

  it('count by their combined level', () => {
    expect(levelsOf({ 1: 1, 2: 1 })).toBe(3);
  });
});
