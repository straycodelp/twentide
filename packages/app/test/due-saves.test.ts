import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@twentide/core';
import { dueSaves } from '../src/shared/due-saves.ts';

const VEX = 'chr_vex';
const entry = (seq: number, type: string, more: Partial<HistoryEntry> = {}): HistoryEntry => ({
  at: { epoch: 'e1', seq } as unknown as HistoryEntry['at'], time: 0, author: 'dm', type, summary: { character: VEX }, status: 'accepted', undoable: false, ...more,
});
const hit = (seq: number, dc: number, character = VEX): HistoryEntry => entry(seq, 'damageTargets', { summary: {}, saves: [{ character, dc }] });

describe('the concentration saves a character owes', () => {
  it('are one for each damage, and each save made answers the oldest', () => {
    const hits = [hit(1, 10), hit(2, 13), hit(3, 20, 'chr_other')];
    expect(dueSaves(hits, VEX)).toEqual([{ entry: 'e1:1', dc: 10 }, { entry: 'e1:2', dc: 13 }]);
    expect(dueSaves([...hits, entry(4, 'concentrationSave')], VEX)).toEqual([{ entry: 'e1:2', dc: 13 }]);
  });

  it('are void once another concentration starts or this one ends, not when any spell is cast', () => {
    expect(dueSaves([hit(1, 13), entry(2, 'endConcentration')], VEX)).toEqual([]);
    expect(dueSaves([hit(1, 13), entry(2, 'castSpell', { summary: { character: VEX, concentration: 'con_1' } })], VEX)).toEqual([]);
    expect(dueSaves([hit(1, 13), entry(2, 'castSpell')], VEX)).toHaveLength(1);
  });

  it('are not answered by a refused save', () => {
    expect(dueSaves([hit(1, 13), entry(2, 'concentrationSave', { status: 'rejected' })], VEX)).toHaveLength(1);
  });
});
