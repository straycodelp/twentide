// The magic items of the SRD on a sheet: the numbers are those the document prints, worked out by hand.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type DerivedSheet, type RulesCharacter } from '@twentide/core';
import { parseContentPack } from '@twentide/core/packs';
import { PACK_FILE } from '../src/load.ts';

const raw: unknown = JSON.parse(readFileSync(PACK_FILE, 'utf8'));
const { entries } = parseContentPack(raw);
const packs = srdEngine.loadPacks([raw]);
const id = (slug: string): string => `srd52:item/${slug}`;

// Strength 16 (+3), Dexterity 14 (+2), proficiency +2: a plain longsword hits at +5 for 1d8+3.
const fighter = (...items: string[]): RulesCharacter => ({
  id: 'c', species: 'srd52:species/human', background: null, abilities: { str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
  classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }],
  inventory: items.map((slug) => ({ item: id(slug), quantity: 1, equipped: true, attuned: true })),
});
const sheet = (...items: string[]): DerivedSheet => srdEngine.derive(fighter(...items), packs);
const attack = (slug: string) => {
  const found = sheet(slug).attacks.find((a) => a.source === id(slug));
  return found && [found.attackBonus, found.damage?.dice, found.damage?.bonus, found.damage?.type];
};

describe('a weapon with a bonus', () => {
  const weapons = Object.entries(entries).filter(([, e]) => e.kind === 'item' && e.data?.['weapon'] !== undefined && e.data['category'] !== 'magic-items');

  it('has a +1, a +2 and a +3 version for each of the 38 weapons, that hit and hurt that much more', () => {
    expect(weapons).toHaveLength(38);
    for (const [plain] of weapons) {
      const slug = plain.slice(id('').length);
      const [hit, dice, bonus, type] = attack(slug) as [number, string, number, string];
      for (const n of [1, 2, 3]) expect(attack(`${slug}-${n}`), `${slug} +${n}`).toEqual([hit + n, dice, bonus + n, type]);
    }
  });

  it('is named and described as that weapon in both languages, with the rarity of its bonus', () => {
    const sword = entries[id('longsword-2')];
    expect(sword?.text['en']).toMatchObject({ name: 'Longsword +2', desc: expect.stringMatching(/^Weapon \(Longsword\)\nRare \(\+2\)\n/) });
    expect(sword?.text['it']).toMatchObject({ name: 'Spada lunga +2', desc: expect.stringMatching(/^Arma \(spada lunga\)\nRaro \(\+2\)\n/) });
    expect([1, 2, 3].map((n) => entries[id(`dagger-${n}`)]?.data?.['rarity'])).toEqual(['uncommon', 'rare', 'very-rare']);
  });
});

describe('the charges of an item', () => {
  const counted = (slug: string) => {
    const uses = sheet(slug).resources.find((r) => r.id === `uses:${id(slug)}`);
    return [uses?.max, uses?.recovery, packs.charges(id(slug))?.regains];
  };

  it.each([
    ['wand-of-fireballs', [7, 'long', '1d6+1']],
    ['staff-of-the-magi', [50, 'long', '4d6+2']],
    ['staff-of-power', [20, 'long', '2d8+4']],
    ['gem-of-seeing', [3, 'long', '1d3']],
    ['rod-of-resurrection', [5, 'long', '1']],
    ['eyes-of-charming', [3, 'long', null]],
  ] as const)('%s', (slug, expected) => {
    expect(counted(slug)).toEqual(expected);
  });

  it('that never come back, or not by the day, stay in the text', () => {
    for (const slug of ['gem-of-brightness', 'luck-blade', 'ring-of-three-wishes', 'talisman-of-pure-good', 'figurine-of-wondrous-power']) {
      expect(counted(slug)[0], slug).toBeUndefined();
    }
  });
});

describe('a magic weapon of one kind', () => {
  it.each([
    ['dagger-of-venom', [6, '1d4', 4, 'piercing']],
    ['dwarven-thrower', [8, '1d8', 6, 'bludgeoning']],
    ['javelin-of-lightning', [5, '1d6', 3, 'piercing']],
    ['mace-of-disruption', [5, '1d6', 3, 'bludgeoning']],
    ['mace-of-smiting', [6, '1d6', 4, 'bludgeoning']],
    ['quarterstaff-of-the-acrobat', [7, '1d6', 5, 'bludgeoning']],
    ['rod-of-lordly-might', [8, '1d6', 6, 'bludgeoning']],
    ['scimitar-of-speed', [7, '1d6', 5, 'slashing']],
    ['staff-of-striking', [8, '1d6', 6, 'bludgeoning']],
    ['staff-of-withering', [5, '1d6', 3, 'bludgeoning']],
    ['sun-blade', [7, '1d8', 5, 'radiant']],
    // Its Strength of 20 counts too: +5.
    ['thunderous-greatclub', [7, '1d8', 5, 'bludgeoning']],
  ] as const)('%s', (slug, expected) => {
    expect(attack(slug)).toEqual(expected);
  });

  it('the Dwarven Thrower is thrown at 20/60, and the Sun Blade can be used with Dexterity', () => {
    expect(entries[id('dwarven-thrower')]?.data).toMatchObject({ weapon: { throwRange: { normal: 20, long: 60 } } });
    const quick = { ...fighter('sun-blade'), abilities: { ...fighter().abilities, str: 8, dex: 18 } };
    expect(srdEngine.derive(quick, packs).attacks.find((a) => a.source === id('sun-blade'))).toMatchObject({ ability: 'dex', attackBonus: 8 });
  });
});

describe('magic armor and shields', () => {
  it.each([
    // Unarmored: 10 + 2.
    [[], 12],
    [['shield'], 14],
    [['shield-1'], 15],
    [['shield-3'], 17],
    [['shield-of-the-cavalier'], 16],
    [['sentinel-shield'], 14],
    [['chain-mail'], 16],
    [['chain-mail', 'armor-2'], 18],
    [['chain-mail', 'shield-1', 'armor-1'], 20],
    [['glamoured-studded-leather'], 15],
    [['dragon-scale-mail'], 17],
    [['armor-of-invulnerability'], 18],
    [['plate-armor', 'dwarven-plate'], 20],
  ] as const)('%j: armor class %i', (items, ac) => {
    expect(sheet(...items).armorClass).toBe(ac);
  });

  it('the bonus of an armor gives nothing to who wears none', () => {
    for (const slug of ['armor-3', 'demon-armor', 'dwarven-plate', 'elven-chain']) expect(sheet(slug).armorClass, slug).toBe(12);
  });
});

describe('other numbers', () => {
  it('resistances, a swimming speed, a skill and charges', () => {
    expect(sheet('armor-of-invulnerability').defenses.resistance.toSorted()).toEqual(['bludgeoning', 'piercing', 'slashing']);
    expect(sheet('cloak-of-the-manta-ray').movement).toMatchObject({ swim: 60 });
    expect(sheet('gloves-of-thievery').skills.find((s) => s.id.endsWith('/sleight-of-hand'))?.bonus).toBe(7);
    expect(sheet('eyes-of-charming').resources.find((r) => r.entry === id('eyes-of-charming'))).toMatchObject({ max: 3, recovery: 'long' });
  });
});

describe('what stays text', () => {
  it('the bonus of a magic weapon that can be of several kinds, and of ammunition', () => {
    const promised = Object.entries(entries).flatMap(([key, e]) => {
      const says = /\+\d bonus to (?:the )?attack rolls and damage rolls made with/.test(e.text['en']?.['desc'] ?? '');
      return e.kind === 'item' && says && e.data?.['enhancement'] === undefined ? [key.slice(id('').length)] : [];
    });
    expect(promised.toSorted()).toEqual([
      'ammunition-2', 'ammunition-3', 'berserker-axe', 'defender', 'dragon-slayer', 'energy-bow', 'giant-slayer', 'hammer-of-thunderbolts',
      'holy-avenger', 'luck-blade', 'nine-lives-stealer', 'vorpal-sword', 'weapon-1', 'weapon-2', 'weapon-3',
    ]);
  });
});
