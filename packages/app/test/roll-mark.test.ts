import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RollSource } from '@twentide/core';
import { loadContent } from '../src/content.ts';
import { conditionRolls, markOf, skillMark } from '../src/shared/roll-mark.ts';

const { rules } = loadContent([JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'))]);
const up = (source: string): RollSource => ({ mode: 'advantage', source });
const down = (source: string): RollSource => ({ mode: 'disadvantage', source });
const on = (roll: 'initiative' | 'skill', ...slugs: string[]) => conditionRolls(Object.fromEntries(slugs.map((s) => [`srd52:condition/${s}`, {}])) as never, roll, rules);
const POISONED = 'srd52:condition/poisoned';

describe('how a roll is made', () => {
  it('is as usual when nothing speaks of it', () => {
    expect(markOf([])).toBeNull();
  });

  it('any number of advantages and disadvantages cancel out, and each is told', () => {
    expect(markOf([up('a'), up('b')])).toEqual({ mode: 'advantage', advantage: ['a', 'b'], disadvantage: [] });
    expect(markOf([down('c'), down('c')])).toEqual({ mode: 'disadvantage', advantage: [], disadvantage: ['c'] });
    expect(markOf([up('a'), up('b'), down('c')])).toEqual({ mode: 'cancelled', advantage: ['a', 'b'], disadvantage: ['c'] });
  });
});

describe('the conditions', () => {
  it('Poisoned hinders every check, initiative too', () => {
    expect(on('skill', 'poisoned')).toEqual([down(POISONED)]);
    expect(on('initiative', 'poisoned')).toEqual([down(POISONED)]);
  });

  it('who cannot act has disadvantage on initiative, who is invisible advantage, and neither on a skill', () => {
    for (const slug of ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']) expect(on('initiative', slug), slug).toEqual([down(`srd52:condition/${slug}`)]);
    expect(on('initiative', 'invisible')).toEqual([up('srd52:condition/invisible')]);
    expect(on('skill', 'stunned', 'invisible')).toEqual([]);
  });

  it('one that depends on the scene, or on the attack, is not counted', () => {
    for (const slug of ['frightened', 'blinded', 'prone', 'restrained', 'grappled', 'charmed', 'deafened']) expect([...on('initiative', slug), ...on('skill', slug)], slug).toEqual([]);
  });
});

describe('the mark of a skill', () => {
  it('is not put by a condition alone, which cancels an advantage all the same', () => {
    expect(skillMark([], on('skill', 'poisoned'))).toBeNull();
    expect(skillMark([up('a')], on('skill', 'poisoned'))).toEqual({ mode: 'cancelled', advantage: ['a'], disadvantage: [POISONED] });
    expect(skillMark([up('a')], [])?.mode).toBe('advantage');
  });
});
