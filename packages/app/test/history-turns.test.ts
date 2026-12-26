import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@twentide/core';
import { byTurn, concerns } from '../src/shared/history-turns.ts';

const VEX = { character: 'chr_vex', name: 'Vex' };
const GOBLIN = { name: 'Goblin' };
let seq = 0;
const entry = (type: string, turn?: HistoryEntry['turn'], extra: Partial<HistoryEntry> = {}): HistoryEntry =>
  ({ at: { epoch: 'e', seq: ++seq }, time: 0, author: 'p', type, summary: {}, status: 'accepted', undoable: false, ...(turn && { turn }), ...extra }) as HistoryEntry;
const at = (round: number, of?: NonNullable<HistoryEntry['turn']>['of'], fight = 'f') => ({ fight, round, ...(of && { of }) });
const shape = (entries: readonly HistoryEntry[]) => byTurn(entries).map((r) => [r.round, r.turns.map((t) => [t.of?.name, t.entries.map((e) => e.type)])]);

describe('the history by turn', () => {
  it('puts the latest first, and says who passed the turn with its title alone', () => {
    const entries = [entry('gainCoins'), entry('startCombat', at(0)), entry('hit', at(1, VEX)), entry('heal', at(1, VEX)), entry('endMyTurn', at(1, VEX)), entry('nextTurn', at(1, GOBLIN)), entry('hit', at(2, VEX))];
    expect(shape(entries)).toEqual([[2, [['Vex', ['hit']]]], [1, [['Vex', ['heal', 'hit']]]], [0, [[undefined, ['startCombat']]]], [null, [[undefined, ['gainCoins']]]]]);
  });

  it('keeps a turn that could not be passed, and two fights apart', () => {
    expect(shape([entry('nextTurn', at(1, VEX), { status: 'rejected' })])).toEqual([[1, [['Vex', ['nextTurn']]]]]);
    expect(shape([entry('hit', at(1, VEX, 'a')), entry('hit', at(1, VEX, 'b'))])).toHaveLength(2);
  });

  it('is empty when only turns passed', () => {
    expect(byTurn([entry('nextTurn', at(1, VEX))])).toEqual([]);
  });
});

describe('what concerns a character', () => {
  it('is what names it, hits it, asks it for a save, or happened in its turn', () => {
    expect(concerns(entry('heal', undefined, { summary: { character2: 'chr_vex' } }), 'chr_vex')).toBe(true);
    expect(concerns(entry('hit', undefined, { targets: [{ target: { character: 'chr_vex' }, amount: 3 }] }), 'chr_vex')).toBe(true);
    expect(concerns(entry('hit', undefined, { saves: [{ character: 'chr_vex', dc: 10 }] }), 'chr_vex')).toBe(true);
    expect(concerns(entry('hit', at(1, VEX), { targets: [{ target: { combatant: 'cbt_gob' }, amount: 3 }] }), 'chr_vex')).toBe(true);
    expect(concerns(entry('hit', at(1, GOBLIN), { summary: { character: 'chr_brom' } }), 'chr_vex')).toBe(false);
  });
});
