import { describe, expect, it } from 'vitest';
import type { Explained } from '@twentide/core';
import { beyondAbility, madeOf, sumText, targetOf } from '../src/shared/made-of.ts';

const explained = (parts: Explained['parts'], forced = false): Explained => ({ total: 10, forced, parts });
const ARMOR = { part: 'armor', value: 16, ref: 'a' } as const;
const BASE = { part: 'base', value: 10, ref: null } as const;
const name = (p: { readonly part: string, readonly ref: string | null }) => p.ref ?? p.part;
const dex = (value: number) => ({ part: 'ability', value, ref: 'dex' }) as const;

describe('what a number is made of', () => {
  it('keeps the order, and names a shield by its own word', () => {
    expect(madeOf(explained([ARMOR, { part: 'shield', value: 2, ref: 'b' }]))).toEqual([ARMOR, { part: 'shield', value: 2, ref: null }]);
  });

  it('drops a part that adds nothing, but not the armor', () => {
    expect(madeOf(explained([ARMOR, dex(0)]))).toEqual([ARMOR]);
    expect(madeOf(explained([{ ...ARMOR, value: 0 }]))).toHaveLength(1);
  });

  it('says nothing of a forced number or of one without parts', () => {
    expect(madeOf(explained([ARMOR], true))).toBeNull();
    expect(madeOf(explained(undefined as unknown as Explained['parts']))).toBeNull();
    expect(madeOf(null)).toBeNull();
  });

  it('tells a skill that is its ability alone from one with more', () => {
    expect(beyondAbility([dex(3)])).toBe(false);
    expect(beyondAbility([])).toBe(false);
    expect(beyondAbility([dex(3), { part: 'proficiency', value: 3, ref: null }])).toBe(true);
    expect(beyondAbility([{ part: 'proficiency', value: 3, ref: null }])).toBe(true);
  });
});

describe('the sum in one line', () => {
  it('gives each part its value, and the base no name', () => {
    expect(sumText([BASE, dex(2)], name)).toBe('10 + 2\u00a0dex');
    expect(sumText([dex(5), { part: 'proficiency', value: 3, ref: null }], name)).toBe('5\u00a0dex + 3\u00a0proficiency');
  });

  it('subtracts what is negative, also when it comes first', () => {
    expect(sumText([BASE, dex(-1)], name)).toBe('10 − 1\u00a0dex');
    expect(sumText([dex(-1), { part: 'proficiency', value: 3, ref: null }], name)).toBe('−1\u00a0dex + 3\u00a0proficiency');
  });

  it('names a part that is alone without its value, which is the number itself', () => {
    expect(sumText([ARMOR], name)).toBe('a');
  });

  it('keeps a value and its name on one line', () => {
    expect(sumText([ARMOR, dex(2)], name)).toContain('16\u00a0a');
  });
});

describe('what explains a number that can be fixed', () => {
  it('is found from its key, and is nothing for one no rule explains', () => {
    expect(targetOf('ac')).toEqual({ kind: 'ac' });
    expect(targetOf('save.dex')).toEqual({ kind: 'save', ability: 'dex' });
    expect(targetOf('skill.srd52:skill/arcana')).toEqual({ kind: 'skill', id: 'srd52:skill/arcana' });
    expect(targetOf('spellDc.srd52:class/wizard')).toEqual({ kind: 'spellDc', class: 'srd52:class/wizard' });
    expect(targetOf('attackBonus.srd52:item/dagger')).toEqual({ kind: 'attack', source: 'srd52:item/dagger' });
    for (const key of ['attackBonus.unarmed', 'hpMax', 'slots.3', 'skillLevel.srd52:skill/arcana']) expect(targetOf(key), key).toBeNull();
  });
});
