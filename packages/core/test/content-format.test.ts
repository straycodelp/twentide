// Format 2 packs: a mistake refuses a pack being added, and the engine understands all we write.
import { parsePack as parseEnginePack } from 'srd-rules-engine';
import { describe, expect, it } from 'vitest';
import { addingProblems, parseContentPack, parsePack, toEngineEntry, type ContentEffect } from '../src/packs/index.ts';

type Fields = Record<string, unknown>;
const text = { en: { name: 'Test' } };
const base = { kind: 'pack', format: 2, version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'] };
const pack = (id: string, entries: Fields, more: Fields = {}) => ({ ...base, id, entries, ...more });
const trait = (effects: unknown[], more: Fields = {}) => ({ kind: 'trait', text, data: {}, effects, ...more });
const withEffects = (...effects: unknown[]) => pack('a', { 'a:trait/x': trait(effects) });
const requires = (...ids: string[]) => ({ requires: ids.map((id) => ({ id, version: '1.0.0' })) });

const srdLike = parseContentPack(
  pack('base', {
    'base:skill/stealth': { kind: 'skill', text, data: { ability: 'dex' } },
    'base:proficiency/skill-stealth': { kind: 'proficiency', text, data: { category: 'skill', target: 'stealth' } },
    'base:condition/poisoned': { kind: 'condition', text, data: {} },
    'base:school/evocation': { kind: 'school', text, data: {} },
    'base:language/elvish': { kind: 'language', text, data: { type: 'standard' } },
    'base:spell/bolt': { kind: 'spell', text, data: { level: 1 } },
    'base:item/club': { kind: 'item', text, data: {} },
    'base:feat/flagged': { kind: 'feat', text, data: { category: 'origin' }, effects: [{ type: 'flag', id: 'sworn' }] },
    'base:class/sage': {
      kind: 'class', text,
      data: {
        hitDie: 8, primaryAbility: ['int'], startingChoices: [], multiclassing: { prerequisites: [], proficiencies: [] },
        levels: [{ level: 1, abilityScoreImprovements: 0, features: [], classSpecific: { lore: 1 } }],
      },
    },
  }),
);

/** One effect of every type, with every field that can stand beside the others. */
const EVERY: readonly Fields[] = [
  { type: 'choice', id: 'c', choose: 1, grants: 'spell', from: ['base:spell/bolt'], free: true, spellLevel: 1, spellUpTo: 2, spellClass: 'base:class/sage', spellClasses: ['base:class/sage'], ritual: true, atWill: true, rest: 'long', countsAsKnown: true, chooseBy: 'lore' },
  { type: 'choice', id: 'd', choose: 1, grants: 'feat', from: ['base:feat/flagged'], featCategory: 'origin' },
  { type: 'choice', id: 'e', choose: 1, grants: 'abilityBonus', from: ['str'], value: 1 },
  { type: 'uses', term: { classLevel: 'base:class/sage' }, recharge: 'long', minLevel: 2, pool: true, min: 1, shortRegain: 1 },
  { type: 'spends', pool: 'focus', cost: 2, own: 'first' },
  { type: 'flag', id: 'mark' },
  { type: 'spellAbility', ability: 'int' },
  { type: 'abilityBonus', ability: 'str', value: 1, max: 24 },
  { type: 'proficiency', category: 'skill', target: 'stealth', orExpertise: true },
  { type: 'trait', id: 'a:trait/x', minLevel: 3 },
  { type: 'grantSpell', spell: 'base:spell/bolt', minLevel: 3, free: true, rest: 'short', atWill: false },
  { type: 'spellList', spells: ['base:spell/bolt'], classes: ['base:class/sage'], fromClasses: ['base:class/sage'], noCantrips: true },
  { type: 'spellbookSchool', school: 'evocation', count: 2, level: 3 },
  { type: 'unarmedStrike', dice: '1d6', damageType: 'slashing' },
  { type: 'spellDamage', plus: 'int', spell: 'base:spell/bolt', school: 'evocation', damageType: 'fire', once: true },
  { type: 'spellHealing', plusSlotLevel: 2, maxDice: true, selfPlusSlotLevel: 2 },
  { type: 'extraDamage', damageType: 'fire', steps: [{ minLevel: 1, dice: '1d8' }], note: 'oncePerTurn' },
  { type: 'modifier', target: 'skill', value: 1, plus: 'proficiency', skill: 'stealth', when: 'heavyArmor', minLevel: 2, min: 1 },
  { type: 'movement', mode: 'fly', feet: 'walk', when: 'unarmored' },
  { type: 'sense', sense: 'darkvision', range: 60, when: 'unarmored' },
  { type: 'attunementMax', value: 4 },
  { type: 'carryingCapacity', value: 2 },
  { type: 'abilityFloor', ability: 'str', value: 19 },
  { type: 'armorClassFloor', value: 17 },
  { type: 'rollDie', die: 4, on: ['attack', 'save'], once: true },
  { type: 'speedMultiplier', value: 2 },
  { type: 'defense', kind: 'resistance', damage: 'fire', when: 'heavyArmor' },
  { type: 'damageReduction', value: 3, plus: 'proficiency', damage: ['slashing'], when: 'heavyArmor', note: 'nonmagical' },
  { type: 'halfProficiency', round: 'down', abilities: ['str'], skillsOnly: true },
  { type: 'unarmoredDefense', base: 10, add: ['wis'], shield: true, noDex: true },
  { type: 'featureValue', name: 'dc', term: { mod: 'cha' }, minLevel: 2, bonus: 'dc' },
  { type: 'conditionImmunity', condition: 'poisoned' },
  { type: 'extraAttack', attacks: 2, minLevel: 5 },
  { type: 'selfHeal', dice: '1d10', perLevel: 1, martialArts: true, plus: 'wis', minimum: 1 },
  { type: 'checkBoost', dice: '1d10', spends: 'a:trait/x' },
  { type: 'critRange', min: 19 },
  { type: 'd20Floor', value: 10, on: 'proficientSkills' },
  { type: 'rollAdvantage', on: 'skill', skill: 'stealth' },
  { type: 'when', requires: { all: [{ level: 5 }, { not: { any: [{ flag: 'mark' }, { has: 'base:feat/flagged' }] } }] }, effects: [{ type: 'critRange', min: 18 }] },
];
const all = withEffects(...EVERY);

describe('every effect', () => {
  it('is accepted, with names that all lead somewhere', () => {
    expect(addingProblems(parseContentPack({ ...all, ...requires('base') }), [srdLike])).toEqual([]);
  });

  it('is written in words the engine knows: its schema drops none', () => {
    const entry = parseContentPack(all).entries['a:trait/x'];
    const engine = entry && toEngineEntry('a:trait/x', entry, () => null);
    const manifest = { id: 'a', ruleset: 'custom', version: '1.0.0', license: 'x', attribution: '' };
    expect(parseEnginePack({ manifest, entries: [engine] }).entries).toEqual([engine]);
  });

  it.each(EVERY.map((e) => [String(e['type']), e] as const))('is refused with a field %s does not have', (_, effect) => {
    expect(() => parseContentPack(withEffects({ ...effect, wen: 'heavyArmor' }))).toThrow(/a:trait\/x|wen|effects/);
  });
});

describe('what the engine reads from ours', () => {
  const effects = (list: readonly unknown[], recharge: 'short' | 'long' | null = null) => {
    const entry = parseContentPack(withEffects(...list)).entries['a:trait/x'];
    return entry && toEngineEntry('a:trait/x', entry, () => recharge)?.effects;
  };

  it('is the requirement as a string', () => {
    expect((effects([EVERY.at(-1)]) as Fields[])[0]?.['requires']).toBe('[level:5],!(mark||base:feat/flagged)');
  });

  it('is a counter without what only our play knows', () => {
    const counter = { type: 'uses', term: 1, recharge: 'long', fills: 'play', livesWith: 'a:trait/x', casts: ['base:spell/bolt'] };
    expect(effects([counter])).toEqual([{ type: 'uses', term: 1, recharge: 'long' }]);
  });

  it('is a reserve by its whole id, and nothing when no pack has it', () => {
    const points = { type: 'uses', term: 2, reserve: 'a:reserve/points' };
    expect(effects([points], 'short')).toEqual([{ ...points, recharge: 'short' }]);
    expect(effects([points], null)).toEqual([]);
  });

  it('is nothing for an entry that is only text', () => {
    const entry = parseContentPack(pack('a', { 'a:feat/x': { kind: 'feat', text } })).entries['a:feat/x'];
    expect(entry && toEngineEntry('a:feat/x', entry, () => null)).toBeNull();
  });
});

describe('a pack by itself is refused', () => {
  const ac = { type: 'modifier', target: 'ac', value: 5 };
  it.each<[string, unknown, RegExp]>([
    ['a misspelt field of an effect', withEffects({ ...ac, wen: 'heavyArmor' }), /wen/],
    ['a misspelt condition', withEffects({ type: 'when', requires: { levle: 4 }, effects: [ac] }), /condition/],
    ['a requirement in the words of the engine', withEffects({ type: 'when', requires: '[level:4]', effects: [ac] }), /condition/],
    ['a list where an object is expected', withEffects({ type: 'when', requires: [], effects: [ac] }), /condition/],
    ['a damage type that is none', withEffects({ type: 'defense', kind: 'resistance', damage: 'firre' }), /damage/],
    ['an effect format 1 had and this one leaves out', withEffects({ type: 'baseSpeed', value: 35 }), /type/],
    ['an option its choice cannot offer', withEffects({ type: 'choice', id: 'c', choose: 1, grants: 'abilityBonus', from: ['strenght'] }), /strenght/],
    ['a counter that says nothing of when it comes back', withEffects({ type: 'uses', term: 1 }), /recharge/],
    ['a reserve whose recharge is said twice', withEffects({ type: 'uses', term: 1, recharge: 'long', reserve: 'a:reserve/p' }), /reserve/],
    ['a counter of a mode that a rest fills', withEffects({ type: 'uses', term: 1, recharge: 'long', livesWith: 'a:trait/x' }), /livesWith/],
    ['a reserve of a mode that a rest fills', pack('a', { 'a:reserve/p': { kind: 'reserve', text, data: { recharge: 'long', livesWith: 'a:trait/x' } } }), /livesWith/],
    ['a cost paid in two ways', withEffects({ type: 'spends', pool: 'focus', entry: 'a:trait/x' }), /exactly one/],
    ['a cost paid in none', withEffects({ type: 'spends' }), /exactly one/],
    ['an unknown fact of a kind', pack('a', { 'a:spell/x': { kind: 'spell', text, data: { levell: 1 } } }), /levell/],
    ['a missing fact of a kind', pack('a', { 'a:species/x': { kind: 'species', text, data: {} } }), /speed/],
    ['facts of a kind that has none', pack('a', { 'a:rule/x': { kind: 'rule', text, data: {} } }), /rule/],
    ['a kind that is none', pack('a', { 'a:spel/x': { kind: 'spel', text } }), /kind/],
    ['a hyphen in its id', pack('a-b', {}), /pack id/],
    ['another format', { ...pack('a', {}), format: 1 }, /format/],
    ['the engine it no longer names', { ...pack('a', {}), engine: { name: 'srd-rules-engine', format: '1' } }, /engine/],
    ['a feature with modes used with a spell', pack('a', { 'a:feature/x': { kind: 'feature', text, use: { modes: {}, withSpell: true } } }), /withSpell/],
    ['an extension of a pack it does not require', pack('a', {}, { extends: { 'b:spell/x': { data: { level: 1 } } } }), /require/],
    ['an extension of its own entry', pack('a', { 'a:spell/x': { kind: 'spell', text } }, { extends: { 'a:spell/x': { data: { level: 1 } } } }), /own/],
  ])('for %s', (_, input, message) => {
    expect(() => parseContentPack(input)).toThrow(message);
  });

  it('but not for conditions one inside the other', () => {
    const nested: ContentEffect = { type: 'when', requires: { level: 2 }, effects: [{ type: 'when', requires: { level: 3 }, effects: [{ type: 'critRange', min: 19 }] }] };
    expect(parseContentPack(withEffects(nested)).entries['a:trait/x']?.effects).toEqual([nested]);
  });
});

describe('a monster is refused', () => {
  const data = (actions: unknown[]) => ({
    type: 'beast', size: 'small', armorClass: [{ value: 12 }], hitPoints: 5, hitDice: '1d6', hitPointsRoll: '1d6 + 2', speed: { walk: 30 },
    abilities: { str: 8, dex: 14, con: 10, int: 2, wis: 10, cha: 4 }, senses: {}, passivePerception: 10, challenge: 0.25, xp: 50, proficiencyBonus: 2,
    conditionImmunities: [], actions,
  });
  const monster = (actions: unknown[], texts: Fields = {}) => pack('a', { 'a:monster/x': { kind: 'monster', text: { en: { name: 'X', ...texts } }, data: data(actions) } });

  it('for two actions of one key, and for a name no action has', () => {
    expect(() => parseContentPack(monster([{ key: 'bite' }], { 'actions.bite.name': 'Bite' }))).not.toThrow();
    expect(() => parseContentPack(monster([{ key: 'bite' }, { key: 'bite' }]))).toThrow(/two actions/);
    expect(() => parseContentPack(monster([{ key: 'bite' }], { 'actions.claw.name': 'Claw' }))).toThrow(/claw/);
    expect(() => parseContentPack(monster([{ key: 'multiattack', multiattack: [{ action: 'claw', count: 2 }] }]))).toThrow(/claw/);
  });

  const bite = { key: 'bite', attack: { bonus: 4, reach: 5, damage: [{ dice: '1d6+2', type: 'piercing' }], conditions: [{ condition: 'prone', maxSize: 'medium' }] } };

  it.each<[string, unknown, RegExp]>([
    ['an attack with no bonus', { key: 'bite', attack: { reach: 5 } }, /bonus/],
    ['a long range with no range', { key: 'bow', attack: { bonus: 4, longRange: 320 } }, /longRange/],
    ['a save with no DC', { key: 'roar', save: { ability: 'wis' } }, /dc/],
    ['an unknown area', { key: 'breath', save: { ability: 'dex', dc: 12, area: { shape: 'blob', size: 15 } } }, /shape/],
    ['a misspelt field of a condition', { ...bite, attack: { ...bite.attack, conditions: [{ condition: 'prone', saveEnd: true }] } }, /saveEnd/],
  ])('for %s', (_, action, message) => {
    expect(() => parseContentPack(monster([bite]))).not.toThrow();
    expect(() => parseContentPack(monster([action]))).toThrow(message);
  });

  it('when added, for a condition nothing is called', () => {
    expect(addingProblems(parseContentPack(monster([{ ...bite, attack: { ...bite.attack, conditions: [{ condition: 'pron' }] } }])), []).join()).toMatch(/condition pron/);
  });

  it('but not for the numbers earlier packs wrote', () => {
    const old = { key: 'bite', attackBonus: 4, damage: [{ dice: '1d6+2', type: 'piercing' }], dc: { ability: 'con', onSave: 'half', value: 11 } };
    expect(() => parseContentPack(monster([old]))).not.toThrow();
  });
});

describe('a pack added to others is refused', () => {
  const problems = (input: unknown, others = [srdLike]) => addingProblems(parseContentPack(input), others).join('; ');
  const using = (effect: unknown, more: Fields = requires('base')) => ({ ...withEffects(effect), ...more });

  it.each<[string, unknown, RegExp]>([
    ['an entry', { type: 'trait', id: 'a:trait/nope' }, /nothing is called a:trait\/nope/],
    ['a skill', { type: 'modifier', target: 'skill', value: 1, skill: 'stelth' }, /skill stelth/],
    ['a proficiency', { type: 'proficiency', category: 'skill', target: 'stelth' }, /skill:stelth/],
    ['a condition', { type: 'conditionImmunity', condition: 'poison' }, /condition poison/],
    ['a school', { type: 'spellbookSchool', school: 'evokation', count: 1 }, /school evokation/],
    ['a language', { type: 'choice', id: 'l', choose: 1, grants: 'language', from: ['elfish'] }, /language elfish/],
    ['a flag', { type: 'when', requires: { not: { flag: 'swron' } }, effects: [{ type: 'critRange', min: 19 }] }, /flag swron/],
    ['a column of a class', { type: 'featureValue', name: 'n', term: { table: 'lores' } }, /column lores/],
  ])('for %s that nothing is called', (_, effect, message) => {
    expect(problems(using(effect))).toMatch(message);
  });

  it('for a name of a pack it does not require, a flag included', () => {
    expect(problems(using({ type: 'grantSpell', spell: 'base:spell/bolt' }, {}))).toMatch(/is of base, which the pack does not require/);
    expect(problems(using({ type: 'when', requires: { flag: 'sworn' }, effects: [{ type: 'critRange', min: 19 }] }, {}))).toMatch(/flag sworn is of base/);
    expect(problems(using({ type: 'grantSpell', spell: 'base:spell/bolt' }))).toBe('');
  });

  it('for being shown to the players on top of a pack that is not', () => {
    const hidden = parseContentPack(pack('dmonly', {}, { visibility: 'dm' }));
    expect(problems(pack('a', {}, requires('dmonly')), [srdLike, hidden])).toMatch(/players receive/);
    expect(problems(pack('a', {}, { ...requires('dmonly'), visibility: 'dm' }), [srdLike, hidden])).toBe('');
  });

  it('for a class with the name of another', () => {
    expect(problems(pack('a', { 'a:class/sage': { kind: 'class', text } }))).toMatch(/base:class\/sage has the same name/);
  });

  it('for an extension that gives a fact twice, or of what is not there', () => {
    const extend = (extension: Fields, id = 'base:spell/bolt') => pack('a', {}, { ...requires('base'), extends: { [id]: extension } });
    expect(problems(extend({ data: { level: 2 } }))).toMatch(/already given: data\.level/);
    expect(problems(extend({ data: { concentration: true } }))).toBe('');
    expect(problems(extend({ data: { level: 2 } }, 'base:spell/nope'))).toBe('extends base:spell/nope: nothing is called base:spell/nope');
    const first = parseContentPack({ ...extend({ data: { concentration: true } }), id: 'b' });
    expect(problems(extend({ data: { concentration: true } }), [srdLike, first])).toMatch(/data\.concentration/);
  });

  it('but not for giving facts to the text-only entry of a format 1 pack, through an alias too', () => {
    const plain = parsePack({
      ...base, format: 1, id: 'plain', entries: { 'plain:spell/comet': { kind: 'spell', text, data: { livello: 2, level: 9 } } }, aliases: { 'plain:spell/cometa': 'plain:spell/comet' },
    });
    const extension = pack('a', {}, { ...requires('plain'), extends: { 'plain:spell/cometa': { data: { level: 2 } } } });
    expect(addingProblems(parseContentPack(extension), [srdLike, plain])).toEqual([]);
  });
});
