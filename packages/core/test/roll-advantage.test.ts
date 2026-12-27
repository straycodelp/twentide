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

  it('is told that the roll itself is not shown yet', () => {
    expect(idleEntries(parseContentPack(keen([advantage])))).toEqual(['example:species/owl']);
  });
});
