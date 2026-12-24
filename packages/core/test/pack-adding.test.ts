// What is checked only when a pack is added: tables with holes, fields nothing reads, and what the engine can now be told.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '../src/index.ts';
import { addingProblems, idleEntries, parseAnyPack, parseContentPack } from '../src/packs/index.ts';

type Fields = Record<string, unknown>;
const srd = parseAnyPack(JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')));
const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);

const pack = (entries: Fields, more: Fields = {}) => ({
  kind: 'pack', format: 2, id: 'x', version: '1.0.0', title: { en: 'X' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '5.2.1' }], entries, ...more,
});
const entry = (kind: string, data: Fields, more: Fields = {}) => ({ kind, text: { en: { name: kind } }, data, ...more });
const row = (level: number, more: Fields = {}) => ({ level, abilityScoreImprovements: 0, features: [], classSpecific: {}, ...more });
const warden = (levels: Fields[], spellcasting?: Fields) => entry('class', {
  hitDie: 8, primaryAbility: ['wis'], startingChoices: [], multiclassing: { prerequisites: [], proficiencies: [] }, levels, ...(spellcasting && { spellcasting }),
});
const problems = (raw: unknown): string => addingProblems(parseContentPack(raw), [srd]).join('; ');
const inClass = (levels: Fields[], spellcasting?: Fields) => problems(pack({ 'x:class/warden': warden(levels, spellcasting) }));
const prepared = { ability: 'wis', startsAtLevel: 1, preparation: { type: 'prepared', levelDivisor: 1, fromTable: true } };

const hero = (over: Partial<RulesCharacter>): RulesCharacter => ({
  id: 'vex', species: 'srd52:species/human', background: null, classes: [], abilities: { str: 14, dex: 14, con: 10, int: 16, wis: 14, cha: 10 }, ...over,
});
const levelsIn = (cls: string, levels: number, subclass: string | null = null) => [{ class: cls, subclass, levels, hpRolls: Array.from({ length: levels }, () => 4) }];
const sheet = (raw: unknown, over: Partial<RulesCharacter>) => srdEngine.derive(hero(over), srdEngine.loadPacks([srd, raw]));

it('the SRD pack itself has nothing unfinished', () => {
  if (srd.format !== 2) throw new Error('the SRD pack is of format 2');
  expect(addingProblems(srd, [])).toEqual([]);
});

describe('the table of a class', () => {
  it('has a row for each level, once', () => {
    expect(inClass(LEVELS.map((l) => row(l)))).toBe('');
    expect(inClass([row(1)])).toMatch(/x:class\/warden: data\.levels: no row for level 2, 3/);
    expect(inClass([...LEVELS, 3].map((l) => row(l)))).toMatch(/more than one row for level 3$/);
  });

  it('gives slots and spells from the level the class casts at', () => {
    const full = (l: number) => row(l, { spellSlots: [2], spellsKnown: 4 });
    expect(inClass(LEVELS.map(full), prepared)).toBe('');
    expect(inClass(LEVELS.map((l) => (l === 7 ? row(l, { spellsKnown: 4 }) : full(l))), prepared)).toMatch(/no spellSlots at level 7$/);
    expect(inClass(LEVELS.map((l) => (l === 7 ? row(l, { spellSlots: [2] }) : full(l))), prepared)).toMatch(/no spellsKnown at level 7$/);
    expect(inClass(LEVELS.map((l) => (l === 1 ? row(l) : full(l))), { ...prepared, startsAtLevel: 2 })).toBe('');
  });

  it('has the columns its features read, from the level they read them', () => {
    const watch = (level: number) => ({
      'x:class/warden': warden(LEVELS.map((l) => row(l, l >= 5 ? { classSpecific: { watches: 2 } } : {}))),
      'x:feature/watch': entry('feature', { level, class: 'x:class/warden' }, { effects: [{ type: 'uses', term: { table: 'watches' }, recharge: 'long' }] }),
    });
    expect(problems(pack(watch(5)))).toBe('');
    expect(problems(pack(watch(3)))).toMatch(/x:feature\/watch: x:class\/warden has no column watches at level 3, 4$/);
  });
});

describe('what nothing reads', () => {
  it('is refused', () => {
    expect(problems(pack({ 'x:trait/a': entry('trait', {}, { media: ['a.png'] }) }))).toMatch(/x:trait\/a: media/);
    const extended = (more: Fields) => problems(pack({}, { extends: { 'srd52:species/elf': more } }));
    expect(extended({ text: { en: { name: 'Elf' } } })).toMatch(/extends srd52:species\/elf: text/);
    expect(extended({ visibility: 'dm' })).toMatch(/visibility/);
  });

  it('is told when it is an effect, in an entry or in an extension', () => {
    const heal = { type: 'selfHeal', dice: '1d6' };
    const raw = pack(
      { 'x:trait/a': entry('trait', {}, { effects: [{ type: 'when', requires: { level: 2 }, effects: [heal] }] }), 'x:trait/b': entry('trait', {}, { effects: [{ type: 'critRange', min: 19 }] }) },
      { extends: { 'srd52:species/elf': { effects: [heal] } } },
    );
    expect(problems(raw)).toBe('');
    expect(idleEntries(parseContentPack(raw))).toEqual(['x:trait/a', 'srd52:species/elf']);
  });
});

describe('what a pack says of itself', () => {
  const read = (more: Fields) => () => parseContentPack(pack({}, more));

  it('may name who wrote it and where it is', () => {
    expect(read({ authors: ['Sam'], url: 'https://example.com/x', description: { en: 'Things.' } })).not.toThrow();
    expect(read({ url: 'http://example.com' })).toThrow(/url/);
    expect(read({ url: 'javascript:alert(1)' })).toThrow(/url/);
    expect(read({ authors: [] })).toThrow(/authors/);
  });

  it('is in any language it declares', () => {
    const inSpanish = (languages: string[]) => pack({ 'x:trait/a': { kind: 'trait', text: { es: { name: 'Vista' } }, data: {} } }, { title: { es: 'Cosas' }, languages });
    expect(problems(inSpanish(['es']))).toBe('');
    expect(() => parseContentPack(inSpanish(['en']))).toThrow(/text in es/);
    expect(read({ languages: ['Spanish'] })).toThrow(/language/);
  });
});

describe('a subclass that casts', () => {
  const casting = { ability: 'int', list: 'srd52:class/wizard', schools: ['abjuration', 'evocation'], startsAtLevel: 3, kind: 'third' };
  const levels = [{ level: 3, features: [], cantripsKnown: 2, spellsKnown: 3, spellSlots: [2] }, { level: 7, features: [], cantripsKnown: 2, spellsKnown: 5, spellSlots: [4, 2] }];
  const knight = (data: Fields = {}, parent = 'srd52:class/fighter') => pack({ 'x:subclass/spellblade': entry('subclass', { levels, spells: [], expanded: [], spellcasting: casting, ...data }, { parent }) });

  it('gives a fighter slots and the spells of its list', () => {
    expect(problems(knight())).toBe('');
    const at = (n: number) => sheet(knight(), { classes: levelsIn('srd52:class/fighter', n, 'x:subclass/spellblade') });
    expect(at(2).spellcasting).toEqual([]);
    expect(at(5).spellSlots).toEqual([2]);
    expect(at(8).spellSlots).toEqual([4, 2]);
    expect(at(5).spellcasting[0]).toMatchObject({ class: 'srd52:class/fighter', ability: 'int', saveDc: 14 });
    expect(JSON.stringify(at(5).spellcasting)).toContain('srd52:spell/shield');
  });

  it('is refused with a table that does not say the spells, or on a class that casts', () => {
    expect(() => parseContentPack(knight({ levels: [{ level: 3, features: [] }] }))).toThrow(/no spellSlots at level 3/);
    expect(() => parseContentPack(knight({ levels: [{ level: 3, features: [], spellSlots: [2] }] }))).toThrow(/both spellSlots and spellsKnown/);
    expect(() => parseContentPack(knight({ spellcasting: undefined }))).toThrow(/subclass with spellcasting/);
    expect(problems(knight({}, 'srd52:class/wizard'))).toMatch(/casts spells already/);
    expect(problems(knight({ spellcasting: { ...casting, schools: ['evokation'] } }))).toMatch(/school evokation/);
  });
});

describe('a class with Pact Magic', () => {
  const rows = (slots: number[]) => LEVELS.map((l) => row(l, { spellSlots: slots, spellsKnown: 3, cantripsKnown: 2 }));
  const pact = { ...prepared, pact: true };

  it('has pact slots, which a short rest gives back', () => {
    const raw = pack({ 'x:class/warden': warden(rows([0, 2]), pact) });
    expect(problems(raw)).toBe('');
    // Alone it has only pact slots; beside another caster they are kept apart.
    expect(sheet(raw, { classes: levelsIn('x:class/warden', 3) }).shortRestSlots).toBe('all');
    const both = sheet(raw, { classes: [...levelsIn('x:class/warden', 3), ...levelsIn('srd52:class/wizard', 3)] });
    expect(both.pactSlots).toEqual({ level: 2, count: 2 });
  });

  it('is refused with slots of two levels', () => {
    expect(() => parseContentPack(pack({ 'x:class/warden': warden(rows([1, 2]), pact) }))).toThrow(/Pact Magic/);
  });
});

describe('an entry with the name of one of the SRD', () => {
  it('is not taken for it', () => {
    const raw = pack({
      'x:feature/rage': entry('feature', {}, { effects: [{ type: 'modifier', target: 'ac', value: 1 }] }),
      'x:spell/magic-weapon': entry('spell', { level: 1 }, { effects: [{ type: 'modifier', target: 'ac', value: 1 }] }),
    });
    const active = (id: string) => sheet(raw, { active: [{ kind: 'entry', id: 'eff_1', entry: id, item: null, level: null, mode: null }] as unknown as NonNullable<RulesCharacter['active']> });
    for (const id of ['x:feature/rage', 'x:spell/magic-weapon']) {
      expect(active(id).armorClass).toBe(sheet(raw, {}).armorClass + 1);
      expect(active(id).defenses.resistance).toEqual([]);
    }
    expect(active('srd52:feature/barbarian-rage').defenses.resistance).toContain('slashing');
  });

  it('keeps the immunity to a condition of its own', () => {
    const immune = (condition: string) =>
      sheet(pack({
        'x:condition/moonstruck': entry('condition', {}),
        'x:trait/calm': entry('trait', {}, { effects: [{ type: 'conditionImmunity', condition }] }),
      }), { granted: ['x:trait/calm'] }).conditionImmunities;
    expect(immune('moonstruck')).toEqual(['x:condition/moonstruck']);
    expect(immune('charmed')).toEqual(['srd52:condition/charmed']);
  });
});
