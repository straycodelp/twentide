// The one search over the content: names in any language first, then the text of the entry.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content.ts';
import { DATA_KINDS, TEXT_KINDS } from '../../core/src/packs/v2/data.ts';
import { characterResults, journalResults } from '../src/shared/own-search.ts';
import { GROUPS, groupsOf, indexOf, KINDS, search, searchGroups, UNSEARCHED } from '../src/shared/search.ts';
import type { CharacterSummary } from '@twentide/core';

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

  it('shows the English name beside the Italian one, and nothing beside the English', () => {
    const fireball = (entries: typeof index) => entries.find((found) => found.id === 'srd52:spell/fireball');
    expect(fireball(index)).toMatchObject({ name: 'Palla di fuoco', other: 'Fireball' });
    const english = indexOf(content, 'en');
    expect(fireball(english)).toMatchObject({ name: 'Fireball', other: null });
    expect(search(english, 'palla di fuoco', 'all')[0]?.id).toBe('srd52:spell/fireball');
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

  it('finds class features, subclasses, traits and backgrounds, and says whose they are', () => {
    expect(ids('ira', 'feature')[0]).toBe('srd52:feature/barbarian-rage');
    expect(ids('champion', 'class')).toContain('srd52:subclass/champion');
    expect(ids('barbaro', 'class')[0]).toBe('srd52:class/barbarian');
    expect(ids('acolyte', 'origin')).toContain('srd52:background/acolyte');
    const from = (id: string) => index.find((found) => found.id === id)?.from;
    expect(from('srd52:feature/barbarian-rage')).toEqual({ ids: ['srd52:class/barbarian'], level: 1 });
    expect(from('srd52:subclass/champion')).toEqual({ ids: ['srd52:class/fighter'], level: null });
    expect(from('srd52:trait/trance')).toEqual({ ids: ['srd52:species/elf'], level: null });
  });

  it('leaves out a trait that is only a name', () => {
    expect(index.map((found) => found.id)).not.toContain('srd52:trait/elemental-affinity-acid');
  });

  it('has decided for every kind of entry: searched, or left out for a reason', () => {
    const searched = GROUPS.flatMap((group) => KINDS[group]);
    const decided = [...searched, ...Object.keys(UNSEARCHED)];
    expect(decided.toSorted()).toEqual([...new Set([...DATA_KINDS, ...TEXT_KINDS])].toSorted());
  });

  it('holds monsters for the DM, and for a player neither them nor what is for the DM alone', () => {
    expect(ids('goblin guerriero')[0]).toBe('srd52:monster/goblin-warrior');
    expect(ids('hidden crown')).toContain('lore:item/crown');
    const player = indexOf(loadContent([srd, lore], { player: true }), 'it');
    expect(search(player, 'hidden crown', 'all')).toEqual([]);
    expect(player.some((found) => found.group === 'monster')).toBe(false);
  });
});

describe("the campaign's own", () => {
  const vex = { id: 'chr_vex', name: 'Vex', classes: [{ class: 'srd52:class/warlock', levels: 5 }] } as unknown as CharacterSummary;
  const own = [...characterResults(content, [vex], 'it'), ...journalResults([{ id: 'note_mill', title: 'Il mulino', date: '2026-12-22', text: 'La Palla di Fuoco lo ha bruciato.' }], 'it')];
  const all = [...own, ...index];

  it('finds a character by name and by class, and an entry of the journal by its text', () => {
    // A weapon mastery has the same name.
    expect(searchGroups(all, 'vex')[0]).toMatchObject({ group: 'character', entries: [{ id: 'chr_vex' }] });
    expect(search(all, 'warlock', 'character').map((e) => e.id)).toEqual(['chr_vex']);
    expect(search(all, 'bruciato', 'journal').map((e) => e.id)).toEqual(['note_mill']);
  });

  it('puts first the group with the best answer, not one whose texts mention it', () => {
    expect(searchGroups(all, 'fireball')[0]?.group).toBe('spell');
    expect(searchGroups(all, 'elf')[0]?.entries[0]?.id).toBe('srd52:species/elf');
    expect(searchGroups(all, 'palla di fuoco').map((g) => g.group)).toContain('journal');
    expect(searchGroups(all, 'f')).toEqual([]);
  });

  it('lists the groups with something in them, the characters and the journal first', () => {
    expect(groupsOf(all)).toEqual(['character', 'journal', ...GROUPS]);
    expect(groupsOf(index)).toEqual(GROUPS);
  });
});
