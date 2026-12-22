import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toRules, srdEngine, type Character, type DerivedSheet } from '@twentide/core';
import { casterOf, castWithUse, givenSpells, spellSources } from '../src/shared/spell-sources.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.16.twentide.json', import.meta.url), 'utf8')) as unknown;
const effect = (type: string, more: object) => ({ type, ...more });
/** Invented: a circle that always prepares two spells and casts one of them for free, and a species that gives a cantrip. */
const pack = {
  kind: 'pack', format: 2, id: 'table', version: '1.0.0', title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '5.2.1-twentide.16' }],
  entries: {
    'table:subclass/lantern': {
      kind: 'subclass', parent: 'srd52:class/druid', text: { en: { name: 'Lantern' } },
      data: {
        expanded: [], levels: [{ level: 3, features: ['table:feature/spark'] }],
        spells: [{ classLevel: 3, spell: 'srd52:spell/guidance' }, { classLevel: 3, spell: 'srd52:spell/guiding-bolt' }],
      },
    },
    'table:feature/spark': {
      kind: 'feature', text: { en: { name: 'Spark' } }, data: { level: 3, subclass: 'table:subclass/lantern' },
      effects: [effect('uses', { term: 2, recharge: 'long', casts: ['srd52:spell/guiding-bolt', 'srd52:spell/bless'] })],
    },
    'table:species/comet': { kind: 'species', text: { en: { name: 'Comet' } }, data: { size: 'medium', speed: 30 }, effects: [effect('trait', { id: 'table:trait/glow' })] },
    'table:trait/glow': {
      kind: 'trait', text: { en: { name: 'Glow' } }, data: {},
      effects: [effect('grantSpell', { spell: 'srd52:spell/light' }), effect('grantSpell', { spell: 'srd52:spell/produce-flame' }), effect('grantSpell', { spell: 'srd52:spell/bless' }), effect('spellAbility', { ability: 'cha' })],
    },
  },
};
const packs = srdEngine.loadPacks([srd, pack]);
const DRUID = 'srd52:class/druid';
const spells = (...ids: string[]) => Object.fromEntries(ids.map((id) => [`srd52:spell/${id}`, {}]));

const character = {
  id: 'chr_test', name: 'Ivo', species: 'table:species/comet', background: null, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 12 },
  classes: [{ class: DRUID, subclass: 'table:subclass/lantern', levels: 3, hpRolls: [8, 5, 5] }],
  choices: {}, granted: {}, inventory: {}, effects: {}, overrides: {}, conditions: {}, exhaustion: 0, forms: { active: null }, arms: {},
  hp: { damage: 0, temp: 0, bonusMax: 0 },
  spells: { [DRUID]: { cantrips: spells('guidance', 'produce-flame'), known: {}, prepared: spells('entangle') } },
  resources: { 'uses:table:feature/spark': { used: 1 } },
} as unknown as Character;
const sheet: DerivedSheet = srdEngine.derive(toRules(character), packs);
const sources = (slug: string) => spellSources(character, sheet, `srd52:spell/${slug}`, (id) => packs.resolve(id));

describe('one row for each spell', () => {
  it('lists outside the classes only what no class has ready, each once', () => {
    expect(sheet.spellcasting[0]?.ready).toEqual(expect.arrayContaining(['srd52:spell/guiding-bolt', 'srd52:spell/produce-flame']));
    expect(givenSpells(sheet).map((g) => g.spell).toSorted()).toEqual(['srd52:spell/bless', 'srd52:spell/light', 'srd52:spell/speak-with-animals']);
  });

  it('keeps the numbers of what gives the spell, when it has its own', () => {
    expect(givenSpells(sheet).find((g) => g.spell === 'srd52:spell/bless')?.casting).toMatchObject({ ability: 'cha' });
  });
});

describe('where a spell comes from', () => {
  it('says the subclass that always prepares it and the uses that cast it', () => {
    expect(sources('guiding-bolt')).toEqual([
      { kind: 'always', class: DRUID, subclass: 'table:subclass/lantern' },
      { kind: 'use', resource: expect.objectContaining({ entry: 'table:feature/spark', max: 2 }), left: 1 },
    ]);
  });

  it('says a pick that does not count because the subclass gives the spell', () => {
    expect(sources('guidance')).toEqual([
      { kind: 'always', class: DRUID, subclass: 'table:subclass/lantern' },
      { kind: 'picked', class: DRUID, list: 'cantrips', counted: false },
    ]);
  });

  it('says a pick and the trait that gives the same spell with its own numbers', () => {
    expect(sources('produce-flame')).toEqual([
      { kind: 'picked', class: DRUID, list: 'cantrips', counted: true },
      { kind: 'granted', from: ['table:trait/glow'], atWill: false, casting: expect.objectContaining({ ability: 'cha' }) },
    ]);
  });

  it('has one source for a prepared spell', () => {
    expect(sources('entangle')).toEqual([{ kind: 'picked', class: DRUID, list: 'prepared', counted: true }]);
  });
});

describe('a feature whose use casts a spell', () => {
  const spark = 'table:feature/spark';

  it('names the counter and every spell a use casts', () => {
    expect(castWithUse(character, sheet, packs.modes(spark), spark)).toEqual({
      resource: expect.objectContaining({ entry: spark }),
      spells: ['srd52:spell/guiding-bolt', 'srd52:spell/bless'],
    });
  });

  it('is told apart with no use left, so that nothing else is spent unasked', () => {
    const spent = { ...character, resources: { 'uses:table:feature/spark': { used: 2 } } } as unknown as Character;
    expect(castWithUse(spent, sheet, null, spark)?.spells).toHaveLength(2);
  });

  it('is not one with forms, one that spends points too, or one that casts nothing', () => {
    expect(castWithUse(character, sheet, { max: 1 } as never, spark)).toBeNull();
    const priced = { ...sheet, spends: { [spark]: { resource: 'uses:table:feature/spark', cost: 1, own: 'too' } } } as unknown as DerivedSheet;
    expect(castWithUse(character, priced, null, spark)).toBeNull();
    expect(castWithUse(character, sheet, null, 'table:trait/glow')).toBeNull();
  });

  it('casts as the class that has the spell ready, or as none', () => {
    expect(casterOf(sheet, 'srd52:spell/guiding-bolt')).toBe(DRUID);
    expect(casterOf(sheet, 'srd52:spell/bless')).toBeNull();
  });
});
