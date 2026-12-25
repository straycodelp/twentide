import { describe, expect, it } from 'vitest';
import type { AttackSheet } from '@twentide/core';
import { turnList, type TurnSources } from '../src/shared/turn-list.ts';

const staff = { source: 'staff', attackBonus: 2, offHand: false, mastery: null } as AttackSheet;
const dagger = { source: 'dagger', attackBonus: 5, offHand: true, mastery: null } as AttackSheet;

const spells: Record<string, { level: number, harms?: boolean, takes?: 'action' | 'bonus' | 'reaction' }> = {
  light: { level: 0 },
  bolt: { level: 0, harms: true },
  frost: { level: 0, harms: true },
  missile: { level: 1 },
  ray: { level: 2, harms: true },
  fireball: { level: 3, harms: true },
  step: { level: 2, takes: 'bonus' },
};

const sources: TurnSources = {
  attacks: [staff],
  features: ['recovery', 'cunning'],
  spells: Object.keys(spells).map((id) => ({ id, caster: 'wizard' })),
  spellAttackBonus: 7,
  takes: (id) => (id === 'recovery' ? ['action'] : id === 'cunning' ? ['bonus'] : [spells[id]?.takes ?? 'action']),
  level: (id) => spells[id]?.level ?? 0,
  harms: (id) => spells[id]?.harms === true,
  payable: () => true,
};

const names = (from: Partial<TurnSources>, activation: 'action' | 'bonus' | 'reaction' = 'action'): string[] =>
  turnList(activation, { ...sources, ...from }).map((i) => (i.kind === 'attack' ? String(i.attack.source) : i.id));

describe('what can be done in a turn, in order', () => {
  it('who casts better than they strike: a cantrip, then the strongest spells', () => {
    expect(names({})).toEqual(['bolt', 'fireball', 'ray', 'missile', 'staff', 'frost', 'recovery', 'light']);
  });

  it('who strikes at least as well as they cast: the weapons first', () => {
    expect(names({ spellAttackBonus: 2 }).slice(0, 3)).toEqual(['staff', 'bolt', 'fireball']);
    expect(names({ spellAttackBonus: null }).slice(0, 1)).toEqual(['staff']);
  });

  it('what cannot be paid goes last', () => {
    expect(names({ payable: (id) => id !== 'fireball' })).toEqual(['bolt', 'ray', 'missile', 'staff', 'frost', 'recovery', 'light', 'fireball']);
  });

  it('a second weapon strikes with the bonus action, before features and spells', () => {
    expect(names({ attacks: [staff, dagger] }, 'bonus')).toEqual(['dagger', 'cunning', 'step']);
  });

  it('nothing when nothing takes it', () => {
    expect(names({}, 'reaction')).toEqual([]);
  });
});
