// A magic weapon's bonus counts for that weapon alone; magic armor and shields give theirs with an effect.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';
import { addingProblems, parseAnyPack, parseContentPack } from '../src/packs/index.ts';

type Fields = Record<string, unknown>;
const srd = parseAnyPack(JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')));
const pack = (entries: Fields, more: Fields = {}) => ({
  kind: 'pack', format: 2, id: 'example', version: '1.0.0', title: { en: 'Example' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '5.2.1' }], entries, ...more,
});
const item = (data: Fields, more: Fields = {}) => ({ kind: 'item', text: { en: { name: 'Item' } }, data, ...more });
const cost = { amount: 1, unit: 'gp' };
const blade = {
  category: 'weapon', cost,
  weapon: { category: 'simple', kind: 'melee', damage: { dice: '1d6', type: 'slashing' }, range: { normal: 5 }, properties: [], proficiency: ['weapon:simple-weapons'] },
};
const coat = {
  category: 'armor', cost,
  armor: { category: 'light', base: 12, dexBonus: true, stealthDisadvantage: false, strengthMinimum: 0, proficiency: ['armor:light-armor'] },
};
const entries = {
  'example:item/plain': item(blade),
  'example:item/keen': item({ ...blade, enhancement: 2 }),
  'example:item/bound': item({ ...blade, enhancement: 1, attunement: true }),
  'example:item/warded': item({ ...coat, rarity: 'rare', attunement: true }, { effects: [{ type: 'modifier', target: 'ac', value: 1 }, { type: 'modifier', target: 'initiative', value: 5 }] }),
  'example:item/coat': item(coat, { effects: [{ type: 'modifier', target: 'ac', value: 1 }] }),
};

const held = (name: string, attuned = false) => ({ item: `example:item/${name}`, quantity: 1, equipped: true, attuned });
const vex = (inventory: ReturnType<typeof held>[]): RulesCharacter => ({
  id: 'vex', species: 'srd52:species/human', background: null,
  classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }],
  abilities: { str: 14, dex: 12, con: 10, int: 10, wis: 10, cha: 10 }, inventory,
});
const packs = srdEngine.loadPacks([srd, pack(entries)]);
const attack = (character: RulesCharacter, name: string) => {
  const found = srdEngine.derive(character, packs).attacks.find((a) => a.source === `example:item/${name}`);
  return found && { hit: found.attackBonus, damage: found.damage?.bonus };
};

describe('the enhancement of a weapon', () => {
  it('adds to its attack and damage rolls, and to no other weapon', () => {
    const character = vex([held('keen'), held('plain')]);
    const alone = attack(vex([held('plain')]), 'plain');
    expect(alone).toEqual({ hit: 4, damage: 2 });
    expect(attack(vex([held('keen')]), 'keen')).toEqual({ hit: 6, damage: 4 });
    expect(attack(character, 'plain')?.hit).toBe(4);
    expect(attack(character, 'keen')?.hit).toBe(6);
  });

  it('is a part of its own when the attack is explained', () => {
    const explained = srdEngine.explain(vex([held('keen')]), packs, { kind: 'attack', source: 'example:item/keen' });
    expect(JSON.stringify(explained)).toMatch(/"part":"enhancement","value":2/);
  });

  it('waits for attunement when the weapon asks for it: until then the weapon is a plain one', () => {
    expect(attack(vex([held('bound')]), 'bound')).toEqual({ hit: 4, damage: 2 });
    expect(attack(vex([held('bound', true)]), 'bound')).toEqual({ hit: 5, damage: 3 });
  });
});

it('a magic armor adds its bonus while it is worn', () => {
  expect(srdEngine.derive(vex([held('coat')]), packs).armorClass).toBe(12 + 1 + 1);
});

it('a magic armor not attuned is a plain armor, and the sheet still counts who is attuned', () => {
  const sheet = (attuned: boolean) => srdEngine.derive(vex([held('warded', attuned)]), packs);
  const numbers = ({ armorClass, initiative, attunement }: ReturnType<typeof sheet>) => ({ armorClass, initiative, used: attunement.used });
  expect(numbers(sheet(false))).toEqual({ armorClass: 13, initiative: 1, used: 0 });
  expect(numbers(sheet(true))).toEqual({ armorClass: 14, initiative: 6, used: 1 });
});

it('of two copies of a weapon only the attuned one counts, with its magic', () => {
  const character = vex([held('bound'), held('bound', true)]);
  const found = srdEngine.derive(character, packs).attacks.filter((a) => a.source === 'example:item/bound');
  expect(found.map((a) => a.attackBonus)).toEqual([5]);
});

describe('a magic version of a weapon', () => {
  const mastery = (data: Fields): string | null | undefined => {
    const sword = { ...srd.entries['srd52:item/longsword']?.data, ...data };
    const loaded = srdEngine.loadPacks([srd, pack({ 'example:item/sword': item(sword) })]);
    const character = { ...vex([held('sword')]), choices: { 'srd52:feature/fighter-weapon-mastery/masteries': ['srd52:item/longsword'] } };
    return srdEngine.derive(character, loaded).attacks.find((a) => a.source === 'example:item/sword')?.mastery;
  };

  it('keeps the mastery of who has mastered the plain one it names', () => {
    expect(mastery({ enhancement: 1 })).toBeNull();
    expect(mastery({ enhancement: 1, copyOf: 'srd52:item/longsword' })).toBe('srd52:property/mastery-sap');
  });
});

describe('an enhancement is refused', () => {
  const problems = (data: Fields): string => {
    try {
      return addingProblems(parseContentPack(pack({ 'example:item/x': item(data) })), [srd]).join();
    } catch (error) {
      return String(error);
    }
  };
  it.each([0, 4, 1.5, '1'])('of %o', (enhancement) => {
    expect(problems({ ...blade, enhancement })).toMatch(/enhancement/);
  });
  it.each([{}, coat])('on what is not a weapon, where it would do nothing', (data) => {
    expect(problems({ ...data, enhancement: 1 })).toMatch(/enhancement: is for a weapon/);
  });
  it('and so is the name of a plain weapon, on what is not one', () => {
    expect(problems({ copyOf: 'srd52:item/longsword' })).toMatch(/copyOf: is for a weapon/);
    expect(problems({ ...blade, copyOf: 'srd52:item/no-such-thing' })).toMatch(/nothing is called srd52:item\/no-such-thing/);
  });
  it('given by an extension to what is not a weapon, but not to a weapon', () => {
    const extending = (id: string) => addingProblems(parseContentPack(pack({}, { extends: { [id]: { data: { enhancement: 1 } } } })), [srd]).join();
    expect(extending('srd52:item/chain-mail')).toMatch(/enhancement: is for a weapon/);
    expect(extending('srd52:item/longsword')).toBe('');
  });
});
