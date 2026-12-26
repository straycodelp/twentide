import { describe, expect, it } from 'vitest';
import { slotsLeft } from '../src/shared/slots-left.ts';

const slots = (used: Record<string, number>, pactUsed = 0): Parameters<typeof slotsLeft>[0] => ({ used, pactUsed });

describe('the slots left', () => {
  it('counts every level and says the highest that can still be cast', () => {
    expect(slotsLeft(slots({ 1: 1, 3: 2 }), { spellSlots: [4, 3, 2], pactSlots: null })).toEqual({ left: 6, total: 9, highest: 2 });
  });

  it('counts Pact Magic with the others', () => {
    expect(slotsLeft(slots({}, 1), { spellSlots: [], pactSlots: { level: 3, count: 2 } })).toEqual({ left: 1, total: 2, highest: 3 });
  });

  it('tells all spent from none to spend', () => {
    expect(slotsLeft(slots({ 1: 2 }), { spellSlots: [2], pactSlots: null })).toEqual({ left: 0, total: 2, highest: null });
    expect(slotsLeft(slots({}), { spellSlots: [], pactSlots: null })).toBeNull();
  });
});
