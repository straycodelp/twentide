import { describe, expect, it } from 'vitest';
import type { Character, DerivedSheet } from '@twentide/core';
import type { Content } from '../src/content.ts';
import { translate } from '../src/i18n/index.ts';
import { requestText } from '../src/shared/request-text.ts';

const sheet = { armorClass: 12, hitPoints: { max: 30 }, overridden: { speed: { value: 40, computed: 30 } }, speed: 40 } as unknown as DerivedSheet;
const vex = { id: 'chr_vex', name: 'Vex', hp: { bonusMax: 0 }, classes: [{ class: 'demo:class/mage', subclass: null, hpRolls: [6, 3] }] } as unknown as Character;
const content = { nameOf: (id: string) => `[${id}]`, derive: () => sheet, explain: (_: unknown, target: { kind: string }) => (target.kind === 'ac' ? { total: 12, forced: false, parts: [{ part: 'base', value: 10, ref: null }, { part: 'ability', value: 2, ref: 'dex' }] } : null) } as unknown as Content;
const known = { characters: { chr_vex: vex }, combat: null };

const say = (type: string, args: Record<string, unknown>, open = true, character: Character | null = vex) =>
  requestText(translate('en'), content, known, { type, args: { character: 'chr_vex', ...args } }, 'en', { open, character: character ?? undefined, by: 'Ada' });

describe('what a request asks', () => {
  it('says from what to what a forced number goes', () => {
    expect(say('setOverride', { key: 'ac', value: 18 })).toEqual({ title: 'Armor class 12 → 18', detail: 'Vex', now: 'It is 12 now (10 + 2\u00a0Dexterity)' });
    expect(say('setOverride', { key: 'ac', value: 18, note: 'shield' }).detail).toBe('Vex · Ada wrote “shield”');
  });

  it('says what a number goes back to when its fixed value is taken away', () => {
    expect(say('setOverride', { key: 'speed', value: null }).title).toBe('Speed 40 → 30');
  });

  it('says only the new value once the request is closed, since the sheet may show it already', () => {
    expect(say('setOverride', { key: 'ac', value: 18 }, false).title).toBe('Armor class 18');
    expect(say('setOverride', { key: 'ac', value: null }, false).title).toBe('Armor class back to the computed value');
  });

  it('says only the new value when the sheet is not at hand', () => {
    expect(say('setOverride', { key: 'ac', value: 18 }, true, null).title).toBe('Armor class 18');
  });

  it('takes the values a correction carries or changes', () => {
    expect(say('correct', { field: 'tempHp', from: 8, to: 5 }, false).title).toBe('Temporary hit points 8 → 5');
    expect(say('correct', { field: 'hpRoll', class: 'demo:class/mage', level: 2, value: 5 }).title).toBe('Hit points rolled at a level 3 → 5');
    expect(say('correct', { field: 'subclass', class: 'demo:class/mage', subclass: 'demo:subclass/evoker' }).title).toBe('Subclass None → [demo:subclass/evoker]');
  });

  it('says what the number is made of only while it waits, and where something explains it', () => {
    expect(say('setOverride', { key: 'ac', value: 18 }, false).now).toBeNull();
    expect(say('setOverride', { key: 'hpMax', value: 40 }).now).toBeNull();
    expect(say('setOverride', { key: 'speed', value: null }).now).toBeNull();
  });

  it('leaves any other command to its name', () => {
    expect(say('gainCoins', { coins: { gp: 5 } })).toEqual({ title: null, detail: 'Vex · 5 gp', now: null });
  });
});
