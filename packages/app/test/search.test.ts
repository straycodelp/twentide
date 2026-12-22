// The one search over the content: names in any language first, then the text of the entry.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content.ts';
import { indexOf, search } from '../src/shared/search.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));

const lore = {
  kind: 'pack',
  format: 1,
  id: 'lore',
  version: '1.0.0',
  title: { en: 'Lore' },
  licence: 'private',
  visibility: 'players',
  languages: ['en', 'it'],
  entries: {
    'lore:rule/height': { kind: 'rule', text: { it: { name: 'Altezza', desc: 'Quanto è alta una creatura.' } }, data: {} },
    'lore:item/crown': { kind: 'item', visibility: 'dm', text: { en: { name: 'Hidden Crown' } }, data: {} },
  },
};

const content = loadContent([srd, lore]);
const index = indexOf(content, 'it');
const ids = (query: string, group: Parameters<typeof search>[2] = 'all') => search(index, query, group).map((found) => found.id);

describe('search', () => {
  it('finds an entry by its name in either language', () => {
    expect(ids('palla di fuoco')[0]).toBe('srd52:spell/fireball');
    expect(ids('fireball')[0]).toBe('srd52:spell/fireball');
  });

  it('ignores accents, case and the shape of an apostrophe', () => {
    expect(ids('ALTEZZA')).toContain('lore:rule/height');
    expect(ids('quanto e alta')).toContain('lore:rule/height');
  });

  it('puts a name that matches before a text that mentions it', () => {
    const found = search(index, 'prono', 'all');
    expect(found[0]?.id).toBe('srd52:condition/prone');
    expect(found.length).toBeGreaterThan(1);
  });

  it('asks every word, in any order', () => {
    expect(ids('fuoco palla')).toContain('srd52:spell/fireball');
    expect(ids('palla zzzz')).toEqual([]);
  });

  it('narrows to one group', () => {
    expect(ids('fuoco', 'spell').every((id) => id.includes(':spell/'))).toBe(true);
    expect(ids('altezza', 'spell')).not.toContain('lore:rule/height');
  });

  it('lists a whole group by name when nothing is typed, and nothing at all over every group', () => {
    expect(ids('')).toEqual([]);
    expect(ids('a')).toEqual([]);
    const conditions = search(index, '', 'rule').map((found) => found.name);
    expect(conditions).toEqual(conditions.toSorted((a, b) => a.localeCompare(b, 'it')));
    expect(conditions.length).toBeGreaterThan(15);
  });

  it('never holds monsters, nor for a player what is for the DM alone', () => {
    expect(index.some((found) => found.id.includes(':monster/'))).toBe(false);
    expect(ids('hidden crown')).toContain('lore:item/crown');
    const player = indexOf(loadContent([srd, lore], { player: true }), 'it');
    expect(search(player, 'hidden crown', 'all')).toEqual([]);
  });
});
