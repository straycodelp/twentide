import { describe, expect, it } from 'vitest';
import type { ActiveEffect } from '@twentide/core';
import { lingeringOf } from '../src/shared/lingering.ts';

const effect = (more: Partial<ActiveEffect> = {}): ActiveEffect => ({
  source: { kind: 'entry', entry: 'demo:spell/ward' }, cause: { character: 'chr_sef' }, addedBy: 'per_dm', group: 'eff_1', concentration: null, duration: { rounds: 10, at: 'start' }, ends: null, lasts: 'removed', ...more,
});
const holder = (name: string, effects: Record<string, ActiveEffect>, concentration: { id: string } | null = null) => ({ name, effects, concentration });

describe('the effects that start counting at the first turn', () => {
  it('are one for each casting, with everyone who has it', () => {
    const found = lingeringOf({ chr_vex: holder('Vex', { eff_1: effect() }), chr_sef: holder('Sef', { eff_2: effect() }) });
    expect(found).toEqual([{ group: 'eff_1', what: { entry: 'demo:spell/ward' }, on: ['Vex', 'Sef'], rounds: 10, concentrating: null }]);
  });

  it('leave out what has no duration and what a fight already counts', () => {
    const counted = effect({ ends: { combat: 'cmb_1', round: 3, turn: null, at: 'start' } });
    expect(lingeringOf({ chr_vex: holder('Vex', { eff_1: effect({ duration: null }), eff_2: counted }) })).toEqual([]);
  });

  it('name who concentrates on it, while they still do', () => {
    const held = { eff_1: effect({ concentration: 'con_1' }) };
    expect(lingeringOf({ chr_sef: holder('Sef', held, { id: 'con_1' }) })[0]?.concentrating).toBe('chr_sef');
    expect(lingeringOf({ chr_sef: holder('Sef', held, { id: 'con_2' }) })[0]?.concentrating).toBeNull();
  });
});
