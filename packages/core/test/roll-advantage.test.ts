// Advantage and disadvantage on a skill move its passive score by 5; a skill given twice can become expertise.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';
import { addingProblems, idleEntries, parseAnyPack, parseContentPack } from '../src/packs/index.ts';

type Fields = Record<string, unknown>;
const srd = parseAnyPack(JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')));
const PERCEPTION = 'srd52:skill/perception';
const keen = (effects: readonly Fields[]) => ({
  kind: 'pack', format: 2, id: 'example', version: '1.0.0', title: { en: 'Example' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: { 'example:species/owl': { kind: 'species', text: { en: { name: 'Owl' } }, data: { size: 'medium', speed: 30 }, effects } },
});
const advantage = { type: 'rollAdvantage', on: 'skill', skill: 'perception' };
const proficient = { type: 'proficiency', category: 'skill', target: 'perception' };

const vex = (over: Partial<RulesCharacter> = {}): RulesCharacter => ({
  id: 'vex', species: 'example:species/owl', background: null,
  classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }],
  abilities: { str: 14, dex: 12, con: 10, int: 10, wis: 14, cha: 10 }, ...over,
});
const loaded = (effects: readonly Fields[]) => srdEngine.loadPacks([srd, keen(effects)]);
const passive = (effects: readonly Fields[], over: Partial<RulesCharacter> = {}) => srdEngine.derive(vex(over), loaded(effects)).passivePerception;

describe('advantage on Perception', () => {
  it('adds 5 to the passive score, once', () => {
    expect(passive([])).toBe(12);
    expect(passive([advantage])).toBe(17);
    expect(passive([advantage, { type: 'rollAdvantage', on: 'skill' }])).toBe(17);
  });

  it('on another skill or on initiative leaves it as it is', () => {
    expect(passive([{ ...advantage, skill: 'stealth' }, { type: 'rollAdvantage', on: 'initiative' }])).toBe(12);
  });

  it('is a part of its own when the score is explained, and the bonus of the skill stays', () => {
    const packs = loaded([advantage]);
    const explained = srdEngine.explain(vex(), packs, { kind: 'passivePerception' });
    expect(explained?.parts).toContainEqual({ part: 'advantage', value: 5, ref: null });
    expect(explained?.parts.reduce((sum, p) => sum + p.value, 0)).toBe(explained?.total);
    expect(srdEngine.derive(vex(), packs).skills.find((s) => s.id === PERCEPTION)?.bonus).toBe(2);
  });

  it('comes from the Sentinel Shield of the SRD while it is held', () => {
    const shield = (equipped: boolean) => passive([], { inventory: [{ item: 'srd52:item/sentinel-shield', quantity: 1, equipped, attuned: false }] });
    expect(shield(true)).toBe(17);
    expect(shield(false)).toBe(12);
  });
});

it('a proficiency with orExpertise is expertise for who has the skill from elsewhere', () => {
  const level = (effects: readonly Fields[]) => srdEngine.derive(vex(), loaded(effects)).skills.find((s) => s.id === PERCEPTION);
  const either = { ...proficient, orExpertise: true };
  expect(level([either])).toMatchObject({ level: 'proficient', bonus: 4 });
  expect(level([proficient, either])).toMatchObject({ level: 'expertise', bonus: 6 });
});

describe('passive Perception and the conditions', () => {
  const POISONED = 'srd52:condition/poisoned';
  const ill = { conditions: [POISONED] };
  const forced = { overrides: { passivePerception: { value: 20, computed: 12 } } };

  it('is 5 lower for who is poisoned, and as usual when an advantage is cancelled', () => {
    expect(passive([], ill)).toBe(7);
    expect(passive([advantage], ill)).toBe(12);
    expect(passive([], { conditions: ['srd52:condition/frightened', 'srd52:condition/invisible', 'srd52:condition/stunned'] })).toBe(12);
  });

  it('says so among its parts, which make the total', () => {
    for (const effects of [[], [advantage]]) {
      const explained = srdEngine.explain(vex(ill), loaded(effects), { kind: 'passivePerception' });
      expect(explained?.parts).toContainEqual({ part: 'disadvantage', value: -5, ref: POISONED });
      expect(explained?.parts.reduce((sum, p) => sum + p.value, 0)).toBe(explained?.total);
    }
  });

  it('stays what the DM fixed, with no warning that its computation changed', () => {
    const sheet = srdEngine.derive(vex({ ...ill, ...forced }), loaded([]));
    expect(sheet.passivePerception).toBe(20);
    expect(sheet.warnings.filter((w) => w.code === 'overrideStale')).toEqual([]);
    expect(srdEngine.explain(vex({ ...ill, ...forced }), loaded([]), { kind: 'passivePerception' })?.parts.some((p) => p.part === 'disadvantage')).toBe(false);
  });

  it('leaves the bonus of the skill alone, and follows it when that is fixed', () => {
    const sheet = srdEngine.derive(vex({ ...ill, overrides: { [`skill.${PERCEPTION}`]: { value: 6, computed: 2 } } }), loaded([]));
    expect(sheet.skills.find((s) => s.id === PERCEPTION)?.bonus).toBe(6);
    expect(sheet.passivePerception).toBe(11);
  });
});

describe('what gives advantage or disadvantage', () => {
  const champion: Partial<RulesCharacter> = { classes: [{ class: 'srd52:class/fighter', subclass: 'srd52:subclass/champion', levels: 3, hpRolls: [10, 6, 6] }] };
  const worn = (...items: string[]) => ({ ...champion, inventory: items.map((i) => ({ item: `srd52:item/${i}`, quantity: 1, equipped: true, attuned: false })) });
  const derived = (over: Partial<RulesCharacter>) => srdEngine.derive(vex(over), loaded([]));
  const on = (over: Partial<RulesCharacter>, skill: string) => derived(over).skills.find((s) => s.id === `srd52:skill/${skill}`)?.rolls;
  const athlete = { mode: 'advantage', source: 'srd52:feature/champion-remarkable-athlete' };

  it('is told for initiative and for the skill it is on, and for no other', () => {
    expect(derived(champion).initiativeRolls).toEqual([athlete]);
    expect(on(champion, 'athletics')).toEqual([athlete]);
    expect(on(champion, 'stealth')).toEqual([]);
    expect(derived({}).initiativeRolls).toEqual([]);
  });

  it('is the armor worn for Stealth, beside what gives advantage on it', () => {
    const mail = { mode: 'disadvantage', source: 'srd52:item/chain-mail' };
    expect(on(worn('chain-mail'), 'stealth')).toEqual([mail]);
    expect(on(worn('chain-mail', 'boots-of-elvenkind'), 'stealth')).toEqual([{ mode: 'advantage', source: 'srd52:item/boots-of-elvenkind' }, mail]);
    expect(on(worn('chain-mail', 'mithral-armor'), 'stealth')).toEqual([]);
    expect(on(worn('leather-armor'), 'stealth')).toEqual([]);
  });
});

describe('a pack', () => {
  const problems = (effect: Fields) => addingProblems(parseContentPack(keen([effect])), [srd]).join('; ');
  it('names a skill that exists', () => {
    expect(problems(advantage)).toBe('');
    expect(problems({ ...advantage, skill: 'percepton' })).toMatch(/percepton/);
  });

  it('cannot name a skill for initiative, nor ask for expertise in what is no skill', () => {
    expect(() => parseContentPack(keen([{ ...advantage, on: 'initiative' }]))).toThrow(/skill/);
    expect(() => parseContentPack(keen([{ ...proficient, category: 'tool', target: 'thieves-tools', orExpertise: true }]))).toThrow(/orExpertise/);
  });

  it('is not told that an advantage does nothing', () => {
    expect(idleEntries(parseContentPack(keen([advantage])))).toEqual([]);
  });
});
