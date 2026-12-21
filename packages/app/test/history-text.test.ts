import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@twentide/core';
import type { Content } from '../src/content.ts';
import { translate } from '../src/i18n/index.ts';
import { entryText, type Known } from '../src/shared/history-text.ts';

const content = { nameOf: (id: string) => `[${id}]` } as unknown as Content;
const known: Known = {
  characters: { chr_vex: { name: 'Vex' } },
  combat: { combatants: { cbt_vex: { kind: 'character', character: 'chr_vex' }, cbt_gob: { kind: 'monster', name: 'Goblin' } } },
};
const say = (summary: HistoryEntry['summary']): string => entryText(translate('en'), content, known, { type: 'x', summary } as unknown as HistoryEntry, 'en');

describe('a line of the history', () => {
  it('names the spell cast and the feature used with its form', () => {
    expect(say({ character: 'chr_vex', spell: 'demo:spell/bolt' })).toBe('Vex · [demo:spell/bolt]');
    expect(say({ character: 'chr_vex', feature: 'demo:feature/seal', option: 'demo:option/light' })).toBe('Vex · [demo:feature/seal] · [demo:option/light]');
  });

  it('names a combatant that is a character, as it does a monster', () => {
    expect(say({ combatant: 'cbt_vex' })).toBe('Vex');
    expect(say({ combatant: 'cbt_gob' })).toBe('Goblin');
  });

  it('names a monster of a fight that is over from the entry itself', () => {
    const over: Known = { ...known, combat: null };
    const entry = { type: 'damageTargets', summary: {}, targets: [{ target: { combatant: 'cbt_gone' }, amount: 28, name: 'Kobold 2' }, { target: { combatant: 'cbt_lost' }, amount: 3 }] };
    expect(entryText(translate('en'), content, over, entry as unknown as HistoryEntry, 'en')).toBe('Kobold 2: 28, ?: 3');
  });
});
