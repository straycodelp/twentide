import { describe, expect, it } from 'vitest';
import type { Fighter } from '../src/shared/Combat.tsx';
import { shareOf, worthOf } from '../src/shared/fight-worth.ts';

const monster = (id: string, xp: number | null, down?: boolean): Fighter => ({ id, name: id, initiative: null, character: null, mine: true, xp, down });
const hero: Fighter = { id: 'vex', name: 'Vex', initiative: null, character: 'chr_vex', mine: true };
const gone = (id: string, down: boolean | null, entry: string | null = 'goblin') => ({ id, name: id, monster: entry, down });
const xpOf = (entry: string): number | null => (entry === 'goblin' ? 50 : null);
const ticked = (worth: ReturnType<typeof worthOf>): string[] => worth.filter((m) => m.defeated).map((m) => m.id);

describe('the monsters a fight gives experience for', () => {
  it('ticks those down, in the order or out of it, and not one still standing', () => {
    const worth = worthOf([hero, monster('down', 50, true), monster('boss', 200, false), monster('unknown', 50)], [gone('fell', true), gone('fled', false), gone('nobody-knows', null)], xpOf);
    expect(ticked(worth)).toEqual(['down', 'fell', 'nobody-knows']);
    expect(worth.map((m) => [m.id, m.removed])).toEqual([['down', false], ['boss', false], ['unknown', false], ['fell', true], ['fled', true], ['nobody-knows', true]]);
  });

  it('leaves out what gives no points, and counts once a monster back in the order', () => {
    expect(worthOf([monster('back', 50), monster('by-hand', null)], [gone('back', true), gone('written', true, null), gone('unlisted', true, 'other')], xpOf).map((m) => m.id)).toEqual(['back']);
  });

  it('shares the points of those ticked, rounded down', () => {
    const worth = worthOf([monster('boss', 200, false)], [gone('one', true), gone('two', true), gone('three', true)], xpOf);
    expect(shareOf(worth, new Set(ticked(worth)), 4)).toEqual({ sum: 150, each: 37 });
    expect(shareOf(worth, new Set(), 4)).toEqual({ sum: 0, each: 0 });
    expect(shareOf(worth, new Set(['boss']), 0)).toEqual({ sum: 200, each: 0 });
  });
});
