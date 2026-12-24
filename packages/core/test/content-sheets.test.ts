// What a format 2 pack says is what the sheet shows: a shape the engine cannot read is refused, not accepted in silence.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';
import { addingProblems, parseAnyPack, parseContentPack } from '../src/packs/index.ts';

type Fields = Record<string, unknown>;
const srd = parseAnyPack(JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')));
const doc = readFileSync(new URL('../../../packs/FORMAT.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const [example, ...recipes] = [...doc.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1] ?? '') as Fields);

const pack = (entries: Fields) => ({
  kind: 'pack', format: 2, id: 'example', version: '1.0.0', title: { en: 'Example' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '5.2.1' }], entries,
});
const entry = (kind: string, data: Fields, more: Fields = {}) => ({ kind, text: { en: { name: kind } }, data, ...more });
const hero = (over: Partial<RulesCharacter>): RulesCharacter => ({
  id: 'vex', species: 'srd52:species/human', background: null, classes: [],
  abilities: { str: 14, dex: 14, con: 10, int: 16, wis: 14, cha: 10 }, ...over,
});
const sheet = (raw: unknown, over: Partial<RulesCharacter>) => srdEngine.derive(hero(over), srdEngine.loadPacks([srd, raw]));
const level = (cls: string, at: number, subclass: string | null = null) => [{ class: cls, subclass, levels: at, hpRolls: Array.from({ length: at }, () => 4) }];

describe('a subclass that adds spells to the list of its class', () => {
  const tide = pack({
    'example:subclass/tide': entry('subclass', { levels: [], spells: [], expanded: ['srd52:spell/cure-wounds'] }, { parent: 'srd52:class/wizard' }),
  });

  it.each([null, 'example:subclass/tide'])('leaves a wizard with subclass %s a sheet', (subclass) => {
    expect(sheet(tide, { classes: level('srd52:class/wizard', 5, subclass) }).level).toBe(5);
  });

  it('offers them', () => {
    const offered = (subclass: string | null) => JSON.stringify(sheet(tide, { classes: level('srd52:class/wizard', 5, subclass) }));
    expect(offered('example:subclass/tide')).toContain('srd52:spell/cure-wounds');
    expect(offered(null)).not.toContain('srd52:spell/cure-wounds');
  });
});

describe('what the engine cannot read is refused', () => {
  const problems = (entries: Fields): string => {
    try {
      return addingProblems(parseContentPack(pack(entries)), [srd]).map((p) => JSON.stringify(p)).join();
    } catch (error) {
      return String(error);
    }
  };
  const casting = (preparation: Fields) => ({
    'example:class/warden': entry('class', {
      hitDie: 8, primaryAbility: ['wis'], startingChoices: [], multiclassing: { prerequisites: [], proficiencies: [] },
      spellcasting: { ability: 'wis', startsAtLevel: 1, preparation },
      levels: Array.from({ length: 20 }, (_, i) => ({ level: i + 1, abilityScoreImprovements: 0, features: [], spellsKnown: 4, spellSlots: [2], classSpecific: {} })),
    }),
  });

  it.each([{ type: 'prepared', fromTable: true }, { type: 'prepared', levelDivisor: 0 }, { type: 'spellbook', initial: 6 }])('a class that casts with %o', (preparation) => {
    expect(problems(casting(preparation))).toMatch(/preparation/);
  });

  it.each([{ type: 'known' }, { type: 'prepared', levelDivisor: 1 }, { type: 'spellbook', initial: 6, perLevel: 2, fromTable: true }])('but not one with %o', (preparation) => {
    expect(problems(casting(preparation))).toBe('');
  });

  const armor = { category: 'light', base: 12, dexBonus: true, stealthDisadvantage: false, strengthMinimum: 0, proficiency: ['armor:light-armor'] };
  it.each([{ armor }, { armor, category: 'armor' }, { armor, cost: { amount: 1, unit: 'gp' } }])('an armor without its category or its cost', (data) => {
    expect(problems({ 'example:item/coat': entry('item', data) })).toMatch(/category|cost/);
  });

  it('a cost in a coin that is not in the rules', () => {
    expect(problems({ 'example:item/coat': entry('item', { cost: { amount: 1, unit: 'pp' } }) })).toMatch(/unit/);
  });
});

describe('the examples of packs/FORMAT.md', () => {
  const entries = Object.assign({}, ...recipes) as Record<string, { readonly data: { readonly levels: readonly Fields[] } }>;
  const warden = entries['example:class/warden'];
  if (!warden) throw new Error('the class of the examples is gone');
  // The page shows the first row of the class's table alone.
  const levels = Array.from({ length: 20 }, (_, i) => ({ ...warden.data.levels[0], level: i + 1, features: i === 0 ? warden.data.levels[0]?.['features'] : [] }));
  const all = pack({ ...entries, 'example:class/warden': { ...warden, data: { ...warden.data, levels } } });

  it('are accepted together', () => {
    expect(recipes).toHaveLength(3);
    expect(addingProblems(parseContentPack(all), [srd])).toEqual([]);
  });

  it('take nothing from a dwarf', () => {
    const dwarf = { species: 'srd52:species/dwarf' };
    const languages = (raw: unknown) => {
      const { proficiencies, choices } = sheet(raw, dwarf);
      return { known: proficiencies.language, choices };
    };
    expect(languages(pack({})).known).toContain('srd52:language/common');
    expect(languages(example)).toEqual(languages(pack({})));
  });

  it('make a class, a weapon, an armor and a background that count', () => {
    const warden = sheet(all, {
      classes: level('example:class/warden', 1), background: 'example:background/lamplighter',
      inventory: [{ item: 'example:item/reed-coat', quantity: 1, equipped: true, attuned: false }, { item: 'example:item/reed-blade', quantity: 1, equipped: true, attuned: false }],
    });
    expect(warden.armorClass).toBe(14);
    expect(JSON.stringify(warden.attacks)).toContain('example:item/reed-blade');
    expect(JSON.stringify(warden)).toContain('example:background/lamplighter/plus-2');
  });
});
