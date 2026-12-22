// What the engine works out and the sheet shows: levels of proficiency, class numbers, costs, granted spells.
// Values worked out by hand from the SRD 5.2.1.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';

const packs = srdEngine.loadPacks([JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.16.twentide.json', import.meta.url), 'utf8')) as unknown]);

/** A level 5 character: Dexterity +3, Charisma +3, Wisdom +2, proficiency +3. */
const make = (species: string, cls: string, subclass: string, choices: RulesCharacter['choices'] = {}): RulesCharacter => ({
  id: 'char-1',
  species: `srd52:species/${species}`,
  background: null,
  abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 16 },
  classes: [{ class: `srd52:class/${cls}`, subclass: `srd52:subclass/${subclass}`, levels: 5, hpRolls: [8, 5, 5, 5, 5] }],
  choices,
});

const derive = (character: RulesCharacter) => srdEngine.derive(character, packs);
const skill = (character: RulesCharacter, slug: string) => derive(character).skills.find((s) => s.id === `srd52:skill/${slug}`);

describe('what the sheet knows', () => {
  it('tells expertise from proficiency and from nothing: a rogue with two skills doubled', () => {
    const rogue = make('human', 'rogue', 'thief', {
      'srd52:class/rogue/rogue-proficiency-1': ['skill:stealth', 'skill:perception', 'skill:acrobatics', 'skill:deception'],
      'srd52:feature/rogue-expertise/expertise': ['stealth', 'perception'],
    });
    expect(skill(rogue, 'stealth')).toMatchObject({ level: 'expertise', bonus: 9 });
    expect(skill(rogue, 'acrobatics')).toMatchObject({ level: 'proficient', bonus: 6 });
    expect(skill(rogue, 'arcana')).toMatchObject({ level: 'none', bonus: 0 });
    expect(derive(rogue).facts).toContainEqual({ kind: 'sneakAttack', params: { dice: '3d6' } });
  });

  it('tells half proficiency: a bard’s Jack of All Trades, and the die and cost of its inspiration', () => {
    const bard = make('human', 'bard', 'college-of-lore');
    expect(skill(bard, 'arcana')).toMatchObject({ level: 'half', bonus: 1 });
    const sheet = derive(bard);
    expect(sheet.facts).toContainEqual({ kind: 'bardicDie', params: { die: 8 } });
    expect(sheet.spends['srd52:feature/college-of-lore-cutting-words']).toEqual({ cost: 1, resource: 'bardicInspiration:bard' });
    expect(sheet.resources).toContainEqual(expect.objectContaining({ id: 'bardicInspiration:bard', kind: 'bardicInspiration' }));
  });

  it('gives a monk its die and the Focus save DC', () => {
    const sheet = derive(make('human', 'monk', 'warrior-of-the-open-hand'));
    expect(sheet.facts).toEqual([
      { kind: 'martialArts', params: { dice: '1d8' } },
      { kind: 'focusSaveDc', params: { dc: 13 } },
    ]);
    expect(sheet.critRange).toBe(20);
  });

  it('gives a Tiefling Champion its critical range and its legacy’s spells, with their numbers', () => {
    const fighter = make('tiefling', 'fighter', 'champion', {
      'srd52:species/tiefling/fiendish-legacy': ['srd52:trait/fiendish-legacy-infernal'],
      'srd52:trait/fiendish-legacy-infernal/spellcasting-ability': ['cha'],
    });
    const sheet = derive(fighter);
    expect(sheet.critRange).toBe(19);
    expect(sheet.grantedSpells.map((g) => g.spell)).toContain('srd52:spell/fire-bolt');
    const bolt = sheet.grantedSpells.find((g) => g.spell === 'srd52:spell/fire-bolt');
    expect(bolt?.casting).toEqual({ ability: 'cha', saveDc: 14, attackBonus: 6 });
    expect(bolt?.from).toEqual(['srd52:trait/fiendish-legacy-infernal']);
  });

  it('names the entry of a counter that a feature gives', () => {
    const sheet = derive(make('human', 'fighter', 'champion'));
    expect(sheet.resources).toContainEqual(expect.objectContaining({ entry: 'srd52:feature/fighter-second-wind' }));
  });

  it('gives a raging barbarian the resistances and the damage, on Strength alone', () => {
    const calm: RulesCharacter = {
      ...make('human', 'barbarian', 'path-of-the-berserker'),
      abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
      inventory: ['greataxe', 'longbow'].map((item) => ({ item: `srd52:item/${item}`, quantity: 1, equipped: true, attuned: false })),
    };
    const raging: RulesCharacter = { ...calm, active: [{ kind: 'entry', entry: 'srd52:feature/barbarian-rage', item: null, level: null }] };
    const damage = (c: RulesCharacter, source: string | null) => derive(c).attacks.find((a) => a.source === source)?.damage?.bonus;
    expect(derive(calm).defenses.resistance).toEqual([]);
    expect(derive(raging).defenses.resistance).toEqual(['bludgeoning', 'piercing', 'slashing']);
    expect([damage(calm, 'srd52:item/greataxe'), damage(raging, 'srd52:item/greataxe')]).toEqual([3, 5]);
    expect([damage({ ...calm, inventory: [] }, null), damage({ ...raging, inventory: [] }, null)]).toEqual([3, 5]);
    expect(damage(raging, 'srd52:item/longbow')).toBe(damage(calm, 'srd52:item/longbow'));
  });
});
