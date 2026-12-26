import { describe, expect, it } from 'vitest';
import { keyId, signingKeyFromSeed, toBase64Url, type HistoryEntry } from '@twentide/core';
import type { Content } from '../src/content.ts';
import { translate } from '../src/i18n/index.ts';
import { about, entryText, type Known } from '../src/shared/history-text.ts';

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

  it('says who gave an item and to whom, and finds it where it went or where it still is', () => {
    const lamp = { inventory: { itm_new: { entry: 'demo:item/lamp' } } };
    const text = (now: Known, summary: Record<string, unknown>): string =>
      entryText(translate('en'), content, now, { type: 'giveItem', summary } as unknown as HistoryEntry, 'en');
    const given = { from: 'chr_vex', to: 'stash', instance: 'itm_old', id: 'itm_new', quantity: 2 };
    expect(text({ ...known, stash: lamp }, given)).toBe('Vex → Party stash · [demo:item/lamp] · ×2');
    expect(text({ ...known, characters: { chr_vex: { name: 'Vex', inventory: { itm_old: { entry: 'demo:item/lamp' } } } } }, given)).toBe('Vex → Party stash · [demo:item/lamp] · ×2');
    expect(text(known, { from: 'stash', to: 'chr_gone', instance: 'itm_old', id: 'itm_new', quantity: 1 })).toBe('Party stash → ?');
    expect(text(known, { stash: 1, item: 'demo:item/lamp', quantity: 1 })).toBe('Party stash · [demo:item/lamp]');
  });

  it('says whose device was admitted, and by itself or not, and whose was revoked', () => {
    const device = toBase64Url(signingKeyFromSeed(new Uint8Array(32).fill(3)).publicKey);
    const now: Known = { ...known, members: { per_alice: { name: 'Alice', role: 'player' } }, devices: { [keyId(device) ?? '']: { person: 'per_alice', revoked: true } } };
    const text = (args: Record<string, unknown>): string => about(translate('en'), content, now, args, 'en');
    expect(text({ device, person: 'per_alice' })).toBe('Alice');
    expect(text({ device, person: 'per_alice', via: 'account' })).toBe('Alice · by itself, with the account');
    expect(text({ device })).toBe('Alice');
    expect(text({ device: 'x', person: 'per_gone' })).toBe('');
    expect(text({ person: 'per_alice', name: 'Alice' })).toBe('Alice');
  });

  it("names an entry of the journal by the title written, or the one it has now", () => {
    const now: Known = { ...known, world: { note_mill0001: { title: 'The mill', date: '2026-12-22', text: '' } } };
    const text = (args: Record<string, unknown>): string => about(translate('en'), content, now, args, 'en');
    expect(text({ id: 'note_mill0001', title: 'A mill', date: '2026-12-22', text: 'Burnt.' })).toBe('A mill');
    expect(text({ id: 'note_mill0001' })).toBe('The mill');
    expect(text({ id: 'note_gone0001' })).toBe('');
  });

  it('says what a feature would make', () => {
    const items = { itm_a: { item: 'demo:item/tonic', quantity: 2 }, itm_b: { item: 'demo:item/venom', quantity: 1 } };
    expect(about(translate('en'), content, known, { character: 'chr_vex', feature: 'demo:feature/brews', items }, 'en')).toBe('Vex · [demo:feature/brews] · [demo:item/tonic] ×2, [demo:item/venom]');
  });

  it('names a monster of a fight that is over from the entry itself', () => {
    const over: Known = { ...known, combat: null };
    const entry = { type: 'damageTargets', summary: {}, targets: [{ target: { combatant: 'cbt_gone' }, amount: 28, name: 'Kobold 2' }, { target: { combatant: 'cbt_lost' }, amount: 3 }] };
    expect(entryText(translate('en'), content, over, entry as unknown as HistoryEntry, 'en')).toBe('Kobold 2: 28, ?: 3');
  });
  it('says whose spell reached the character', () => {
    const now: Known = { ...known, characters: { ...known.characters, chr_brom: { name: 'Brom' } } };
    const entry = { type: 'castSpell', summary: { character: 'chr_vex', entry: 'demo:spell/bless', caster: 'chr_brom' } };
    expect(entryText(translate('en'), content, now, entry as unknown as HistoryEntry, 'en')).toBe('Brom · [demo:spell/bless] · on Vex');
  });

  it('does not name who received a spell as if they had cast it, when who did is not told', () => {
    const entry = { type: 'castSpell', summary: { character: 'chr_vex', entry: 'demo:spell/bless' } };
    expect(entryText(translate('en'), content, known, entry as unknown as HistoryEntry, 'en')).toBe('[demo:spell/bless] · on Vex');
  });

  it('names a combatant of a fight that is over by the name kept', () => {
    const entry = { type: 'setInitiative', summary: { combatant: 'cbt_gone', named: 'Kobold 2' } };
    expect(entryText(translate('en'), content, { ...known, combat: null }, entry as unknown as HistoryEntry, 'en')).toContain('Kobold 2');
  });
});
