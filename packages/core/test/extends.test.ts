// An `extends` that adds `data` or `rules` to another pack's entry reaches the engine,
// also on an entry of a pack that declares no engine.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, parsePack, RulesError, toEnginePacks, type PackV1, type RulesCharacter } from '../src/index.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.13.twentide.json', import.meta.url), 'utf8'));

const base = (over: Record<string, unknown>): Record<string, unknown> => ({
  kind: 'pack',
  format: 1,
  version: '1.0.0',
  title: { en: 'Test' },
  licence: 'private',
  visibility: 'players',
  languages: ['en'],
  entries: {},
  ...over,
});

// Content the engine does not compute: its data is free.
const lore = base({
  id: 'lore',
  aliases: { 'lore:species/old-marshling': 'lore:species/marshling' },
  entries: {
    'lore:species/marshling': { kind: 'species', text: { en: { name: 'Marshling' } }, data: { size: 'middling', speed: 'fast' } },
    'lore:species/plain': { kind: 'species', text: { en: { name: 'Plain' } }, data: { speed: 'fast' } },
  },
});

// Rules for it, in a pack of their own.
const rules = (extensions: Record<string, unknown>, over: Record<string, unknown> = {}): Record<string, unknown> =>
  base({
    id: 'table',
    engine: { name: 'srd-rules-engine', format: '1' },
    requires: [{ id: 'srd52', version: '1.0.0' }, { id: 'lore', version: '1.0.0' }],
    entries: {
      'table:trait/keen-eyes': { kind: 'trait', text: { en: { name: 'Keen eyes' } }, data: {}, rules: { effects: [{ type: 'sense', sense: 'darkvision', range: 60 }] } },
    },
    extends: extensions,
    ...over,
  });

const marshlingRules = {
  data: { size: 'medium', speed: 35 },
  rules: { effects: [{ type: 'trait', id: 'table:trait/keen-eyes' }] },
};

const hero = (species: string): RulesCharacter => ({
  id: 'c',
  species,
  background: null,
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }],
});

// `engine: undefined` in an override stands for a pack that declares none.
const parsed = (...packs: Record<string, unknown>[]): PackV1[] =>
  packs.map((p) => parsePack(Object.fromEntries(Object.entries(p).filter(([, value]) => value !== undefined))));

const load = (...packs: Record<string, unknown>[]) => () => toEnginePacks(parsed(...packs));

describe('extends with data and rules', () => {
  it('gives the engine an entry of a pack without engine, with the data and effects of the extension only', () => {
    const [, engineLore, engineTable] = toEnginePacks(parsed(base({ id: 'srd52', entries: {} }), lore, rules({ 'lore:species/marshling': marshlingRules })));
    expect(engineLore?.entries).toEqual([
      { id: 'lore:species/marshling', kind: 'species', effects: [{ type: 'trait', id: 'table:trait/keen-eyes' }], data: { size: 'medium', speed: 35 } },
    ]);
    expect(engineTable?.entries.map((e) => e.id)).toEqual(['table:trait/keen-eyes']);
  });

  it('the derived sheet follows the extension', () => {
    const packs = srdEngine.loadPacks([srd, lore, rules({ 'lore:species/marshling': marshlingRules })]);
    const sheet = srdEngine.derive(hero('lore:species/marshling'), packs);
    expect(sheet).toMatchObject({ speed: 35, size: 'medium', senses: { darkvision: 60 } });
    expect(sheet.traits).toContain('table:trait/keen-eyes');
  });

  it('a retired id still reaches its entry: an extension follows the alias', () => {
    const packs = srdEngine.loadPacks([srd, lore, rules({ 'lore:species/old-marshling': marshlingRules })]);
    expect(srdEngine.derive(hero('lore:species/marshling'), packs).speed).toBe(35);
  });

  it('adds to an entry the engine already computes: its data keys and effects stay, the new ones follow', () => {
    const packs = srdEngine.loadPacks([
      srd,
      lore,
      rules({ 'srd52:species/human': { rules: { effects: [{ type: 'trait', id: 'table:trait/keen-eyes' }] } } }),
    ]);
    const sheet = srdEngine.derive(hero('srd52:species/human'), packs);
    const plain = srdEngine.derive(hero('srd52:species/human'), srdEngine.loadPacks([srd]));
    expect(sheet.senses).toMatchObject({ darkvision: 60 });
    expect(sheet.speed).toBe(plain.speed);
    expect(sheet.traits).toEqual([...plain.traits, 'table:trait/keen-eyes']);
  });

  it('two packs extending one entry apply in load order', () => {
    const second = base({
      id: 'zeta',
      engine: { name: 'srd-rules-engine', format: '1' },
      requires: [{ id: 'lore', version: '1.0.0' }],
      extends: { 'lore:species/marshling': { rules: { effects: [{ type: 'flag', id: 'second' }] } } },
    });
    const [, engineLore] = toEnginePacks(parsed(base({ id: 'srd52', entries: {} }), lore, rules({ 'lore:species/marshling': marshlingRules }), second));
    expect(engineLore?.entries[0]?.effects).toEqual([{ type: 'trait', id: 'table:trait/keen-eyes' }, { type: 'flag', id: 'second' }]);
  });

  it('refuses what would take over an entry or change it silently', () => {
    // Rules from a pack that declares no engine: they would be in no known format.
    expect(load(lore, rules({ 'lore:species/marshling': marshlingRules }, { engine: undefined }))).toThrow(/need a pack that declares an engine/);
    // The pack's own entry: it can say so in the entry.
    expect(load(lore, rules({ 'table:trait/keen-eyes': { data: { x: 1 } } }))).toThrow(/the entry is the pack's own/);
    // Another kind.
    expect(load(lore, rules({ 'lore:species/marshling': { kind: 'feat', data: {} } }))).toThrow(/the entry is a species/);
    // An entry of a pack this one does not require, which could then be removed under it.
    expect(load(lore, rules({ 'lore:species/marshling': marshlingRules }, { requires: [] }))).toThrow(/which the pack does not require/);
    // Rules other than effects.
    expect(load(lore, rules({ 'lore:species/marshling': { rules: { effects: [], when: 'always' } } }))).toThrow(/rules other than effects/);
  });

  it('text alone is not the engine\'s, from any pack', () => {
    const [engineLore] = toEnginePacks(parsed(lore, rules({ 'lore:species/marshling': { text: { en: { desc: 'More.' } } } }, { engine: undefined })));
    expect(engineLore?.entries).toEqual([]);
  });

  it('what the entry already has stays, and is listed', () => {
    const second = base({ id: 'zeta', engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'lore', version: '1.0.0' }], extends: { 'lore:species/marshling': { parent: 'lore:species/plain', data: { speed: 40 } } } });
    const packs = srdEngine.loadPacks([srd, lore, rules({ 'lore:species/marshling': marshlingRules, 'srd52:species/human': { data: { speed: 90 } } }), second]);
    expect(srdEngine.derive(hero('lore:species/marshling'), packs).speed).toBe(35);
    expect(srdEngine.derive(hero('srd52:species/human'), packs).speed).toBe(30);
    expect(packs.skipped).toEqual([
      { pack: 'table', entry: 'srd52:species/human', problem: 'given', what: 'data.speed' },
      { pack: 'zeta', entry: 'lore:species/marshling', problem: 'given', what: 'data.speed' },
      { pack: 'zeta', entry: 'lore:species/marshling', problem: 'given', what: 'parent' },
    ]);
  });

  it('an extension of an entry no pack has is skipped and listed', () => {
    const packs = srdEngine.loadPacks([srd, lore, rules({ 'lore:species/ghost': marshlingRules, 'lore:species/marshling': marshlingRules })]);
    expect(packs.skipped).toEqual([{ pack: 'table', entry: 'lore:species/ghost', problem: 'missing', what: 'lore:species/ghost' }]);
    expect(srdEngine.derive(hero('lore:species/marshling'), packs).speed).toBe(35);
  });

  it('a malformed extension is refused when loaded', () => {
    expect(() => srdEngine.loadPacks([srd, lore, rules({ 'lore:species/marshling': { rules: { when: 'always' } } })])).toThrow(RulesError);
  });
});
