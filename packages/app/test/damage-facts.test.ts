// What the damage panel reads: the attacks of the monster whose turn it is, and what each target resists.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Combatant, DmView } from '@twentide/core';
import { loadContent } from '../src/content.ts';
import { defencesOf, strikesOf } from '../src/dm/damage-facts.ts';
import { translate } from '../src/i18n/index.ts';
import { formatDistance } from '../src/i18n/units.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));
const lore = {
  kind: 'pack', format: 1, id: 'lore', version: '1.0.0', title: { en: 'Lore' }, licence: 'private', visibility: 'players', languages: ['en'],
  entries: { 'lore:monster/gust': { kind: 'monster', data: { ac: 16, hp: 66, resistances: 'cold; fire while it burns' }, text: { en: { name: 'Gust', 'actions.1.name': 'Slam', 'actions.1.desc': 'It hits.' } } } },
};
const content = loadContent([srd, lore]);
const say = { t: translate('en'), locale: 'en' as const, unit: 'ft' as const, distance: (feet: number) => formatDistance(feet, 'ft') };
const strikes = (slug: string) => strikesOf(content, `srd52:monster/${slug}`, say);

describe('the attacks a monster deals damage with', () => {
  it('give every type they deal, and what to roll', () => {
    expect(strikes('young-green-dragon')).toEqual([
      { key: 'actions.rend.attack', name: 'Rend', types: ['slashing', 'poison'], detail: '2d6+4 slashing, 2d6 poison' },
      { key: 'actions.poison-breath.save', name: 'Poison Breath', types: ['poison'], detail: '12d6 poison. DC 14 Constitution, half on a success' },
    ]);
  });

  it('leave out damage dealt only in some case, but say it', () => {
    const all = content.idsOfKind('monster').flatMap((id) => strikesOf(content, id, say));
    expect(all.length).toBeGreaterThan(400);
    expect(all.every((s) => s.types.length > 0 && new Set(s.types).size === s.types.length)).toBe(true);
    expect(all.some((s) => s.detail.includes('when the text says so'))).toBe(true);
  });

  it('are none for an entry in words alone, or that no pack has', () => {
    expect(strikesOf(content, 'lore:monster/gust', say)).toEqual([]);
    expect(strikes('nobody')).toEqual([]);
  });
});

const monster = (id: string | null, conditions: Record<string, object> = {}): Combatant => ({ kind: 'monster', monster: id, name: 'M', initiative: 1, ac: null, maxHp: null, damage: 0, conditions, reveal: 'name' });
const character: Combatant = { kind: 'character', character: 'chr_a' as never, initiative: 1, reveal: 'full' };
const viewOf = (defenses: object | null, conditions: object = {}): DmView =>
  ({ state: { characters: { chr_a: { conditions } } }, derived: defenses === null ? {} : { chr_a: { defenses } } }) as unknown as DmView;
const read = (c: Combatant, view: DmView = viewOf(null)) => defencesOf(content, view, c, say);

describe('what a target resists', () => {
  it('is in the entry of a monster and on the sheet of a character', () => {
    expect(read(monster('srd52:monster/skeleton'))).toMatchObject({ known: true, vulnerability: ['bludgeoning'], immunity: ['poison'], written: [] });
    expect(read(character, viewOf({ resistance: ['poison'], immunity: [], vulnerability: [] }))).toMatchObject({ known: true, resistance: ['poison'] });
  });

  it('stays in words where a pack gives words', () => {
    expect(read(monster('srd52:monster/rakshasa')).written.join()).toMatch(/^Vulnerabilities: .*bless/);
    expect(read(monster('lore:monster/gust')).written).toEqual(['Resistances: cold; fire while it burns']);
  });

  it('is not known for a monster typed by hand, or a character whose sheet cannot be made', () => {
    expect(read(monster(null)).known).toBe(false);
    expect(read(monster('gone:monster/x')).known).toBe(false);
    expect(read(character).known).toBe(false);
  });

  it('is every type while petrified, known or not', () => {
    const stone = { 'srd52:condition/petrified': {} };
    expect(read(monster(null, stone)).resistance).toHaveLength(13);
    expect(read(monster('srd52:monster/skeleton', stone))).toMatchObject({ vulnerability: ['bludgeoning'], immunity: ['poison'] });
    expect(read(character, viewOf({ resistance: [], immunity: [], vulnerability: [] }, stone)).resistance).toContain('fire');
  });
});
