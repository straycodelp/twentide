// A player's pickers never offer a DM-only entry of a player-visible pack: the pack reaches
// the phone whole, so the screens leave those entries out; one the player's view refers to still has its name.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));

const lore = {
  kind: 'pack',
  format: 1,
  id: 'lore',
  version: '1.0.0',
  title: { en: 'Lore' },
  licence: 'private',
  visibility: 'players',
  languages: ['en'],
  entries: {
    'lore:item/lantern': { kind: 'item', text: { en: { name: 'Lantern' } }, data: {} },
    'lore:item/crown-of-the-traitor': { kind: 'item', visibility: 'dm', text: { en: { name: 'Crown of the Traitor' } }, data: {} },
  },
};

describe('DM-only entries', () => {
  it('are offered to the DM and not to a player, who still reads their name', () => {
    const dm = loadContent([srd, lore]);
    const player = loadContent([srd, lore], { player: true });
    expect(dm.idsOfKind('item')).toContain('lore:item/crown-of-the-traitor');
    expect(player.idsOfKind('item')).toContain('lore:item/lantern');
    expect(player.idsOfKind('item')).not.toContain('lore:item/crown-of-the-traitor');
    expect(player.idsOfKind('monster')).toEqual([]);
    expect(player.nameOf('lore:item/crown-of-the-traitor', 'en')).toBe('Crown of the Traitor');
  });
});

describe('an item that is only carried', () => {
  it('is gear, a tool or a vehicle, not what is worn or wielded', () => {
    const content = loadContent([srd]);
    for (const id of ['potion-of-healing', 'rope', 'alchemists-supplies', 'cart']) expect(content.carried(`srd52:item/${id}`), id).toBe(true);
    for (const id of ['dagger', 'chain-mail', 'ring-of-protection', 'cloak-of-protection']) expect(content.carried(`srd52:item/${id}`), id).toBe(false);
    expect(content.carried('table:item/unknown')).toBe(false);
  });
});

describe('an id retired by an alias', () => {
  it('is named as the entry that took its place', () => {
    const content = loadContent([srd, { ...lore, aliases: { 'lore:item/lamp': 'lore:item/lantern' } }]);
    expect(content.nameOf('lore:item/lamp', 'en')).toBe('Lantern');
    expect(content.nameOf('lore:item/unknown', 'en')).toBe('unknown');
  });
});

describe('the numbers a monster entry proposes', () => {
  it('are its armor class and average hit points, and null for an entry without them', () => {
    const content = loadContent([srd]);
    const [goblin] = content.idsOfKind('monster').filter((id) => content.nameOf(id, 'en') === 'Goblin Warrior');
    expect(goblin).toBeDefined();
    const numbers = content.monsterNumbers(goblin ?? '');
    expect(numbers.ac).toBeGreaterThan(0);
    expect(numbers.maxHp).toBeGreaterThan(0);
    expect(content.monsterNumbers('lore:item/unknown')).toEqual({ ac: null, maxHp: null });
  });
});
