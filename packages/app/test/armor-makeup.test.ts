import { describe, expect, it } from 'vitest';
import type { Explained } from '@twentide/core';
import { armorMakeup } from '../src/shared/armor-makeup.ts';

const explained = (parts: Explained['parts'], forced = false): Explained => ({ total: 10, forced, parts });

describe('what an armor class is made of', () => {
  it('leaves the base out and keeps the order', () => {
    const made = armorMakeup(explained([{ part: 'armor', value: 16, ref: 'a' }, { part: 'shield', value: 2, ref: 'b' }]));
    expect(made).toEqual([{ part: 'armor', ref: 'a' }, { part: 'shield', ref: null }]);
    expect(armorMakeup(explained([{ part: 'base', value: 10, ref: null }, { part: 'ability', value: 2, ref: 'dex' }]))).toEqual([{ part: 'ability', ref: 'dex' }]);
  });

  it('drops a part that adds nothing, but not the armor', () => {
    const made = armorMakeup(explained([{ part: 'armor', value: 11, ref: 'a' }, { part: 'ability', value: 0, ref: 'dex' }]));
    expect(made).toEqual([{ part: 'armor', ref: 'a' }]);
  });

  it('is empty when there is nothing but the base', () => {
    expect(armorMakeup(explained([{ part: 'base', value: 10, ref: null }]))).toEqual([]);
  });

  it('says nothing of a forced number or of one without parts', () => {
    expect(armorMakeup(explained([{ part: 'armor', value: 16, ref: 'a' }], true))).toBeNull();
    expect(armorMakeup(explained(undefined as unknown as Explained['parts']))).toBeNull();
    expect(armorMakeup(null)).toBeNull();
  });
});
