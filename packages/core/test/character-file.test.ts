// A character leaves a campaign in a file and arrives in another as it left, whatever the file says.
import { describe, expect, it } from 'vitest';
import { characterFile, characterFileName, readCharacterFile, STATE_SCHEMA_VERSION, type CarriedCharacter, type Character } from '../src/index.ts';
import { alice, ALICE, aliceView, campaign, create, HERO, withHero, type Session } from './session.ts';

const ARRIVED = 'chr_arrived01';
const OTHER = 'chr_other00001';
const WARLOCK = 'srd52:class/warlock';
const hero = (s: Session, id = HERO): Character => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no character ${id}`);
  return c;
};
const ok = (s: Session, type: string, args: Record<string, unknown>): void => {
  expect(s.dm(type, args), type).toMatchObject({ status: 'accepted' });
};

/** Vex in the middle of an adventure: hurt, with items, spells, a fight on and effects of hers and of others. */
function adventurer(): Session {
  const s = withHero();
  ok(s, 'createCharacter', create({ id: OTHER, name: 'Bram', class: 'srd52:class/cleric' }));
  ok(s, 'gainLevel', { character: HERO, class: WARLOCK });
  ok(s, 'gainLevel', { character: HERO, class: WARLOCK, subclass: 'srd52:subclass/fiend-patron' });
  ok(s, 'chooseFeature', { character: HERO, key: 'srd52:class/warlock/warlock-proficiency-1', value: ['skill:arcana', 'skill:deception'] });
  ok(s, 'addItem', { character: HERO, id: 'itm_dagger01', item: 'srd52:item/dagger', quantity: 2 });
  ok(s, 'equip', { character: HERO, instance: 'itm_dagger01' });
  ok(s, 'gainCoins', { character: HERO, coins: { gp: 12 } });
  ok(s, 'learnSpell', { character: HERO, class: WARLOCK, spell: 'srd52:spell/eldritch-blast', list: 'cantrips' });
  ok(s, 'prepareSpells', { character: HERO, class: WARLOCK, add: ['srd52:spell/hex'], remove: [] });
  ok(s, 'setText', { character: HERO, field: 'backstory', value: 'Born in the Keep.' });
  ok(s, 'applyDamage', { character: HERO, amount: 5 });
  ok(s, 'addCondition', { character: HERO, condition: 'srd52:condition/poisoned' });
  ok(s, 'setOverride', { character: HERO, key: 'ac', value: 17, note: 'a ward' });
  ok(s, 'startCombat', { combat: 'cmb_fight001', combatants: [{ kind: 'character', id: 'cbt_vex00001', character: HERO }] });
  ok(s, 'startConcentration', { character: HERO, spell: 'srd52:spell/hex', id: 'con_vex00001' });
  const added = (effect: string, by: string, concentration: boolean, spell: string) =>
    ok(s, 'addEffect', {
      targets: { [HERO]: effect }, combat: 'cmb_fight001',
      effect: { source: { kind: 'entry', entry: spell }, cause: { character: by }, concentration, duration: { rounds: 10, at: 'end' }, lasts: 'removed' },
    });
  added('eff_own00001', HERO, true, 'srd52:spell/hex');
  added('eff_bless001', OTHER, false, 'srd52:spell/bless');
  return s;
}

const exported = (s: Session, ...ids: string[]): string => JSON.stringify(characterFile(ids.map((id) => hero(s, id))));
function read(text: string): CarriedCharacter {
  const file = readCharacterFile(text);
  if (file.problem !== null) throw new Error(file.problem);
  return file.characters[0] as CarriedCharacter;
}
const importing = (character: unknown, id = ARRIVED, sv = STATE_SCHEMA_VERSION) => ({ id, sv, character });

describe('a character file', () => {
  it('brings a character to another campaign as it left', () => {
    const from = adventurer();
    const to = campaign();
    expect(to.dm('importCharacter', importing(read(exported(from, HERO))))).toMatchObject({ status: 'accepted' });
    const there = hero(to, ARRIVED);
    const { id: _i, owner: _o, rev: _r, effects: _e, concentration: _c, ...same } = hero(from);
    expect(there).toMatchObject(same);
    expect(there.owner).toBeNull();
    const { warnings: _w, ...sheet } = from.sheet(HERO);
    expect(to.sheet(ARRIVED).hitPoints).toEqual(sheet.hitPoints);
    expect(to.sheet(ARRIVED).armorClass).toBe(17);
  });

  it('leaves behind what belongs to the campaign: who plays it, the fight, the other creatures', () => {
    const s = adventurer();
    ok(s, 'endCombat', { combat: 'cmb_fight001' });
    ok(s, 'archiveCharacter', { character: HERO });
    const text = exported(s, HERO);
    for (const secret of [ALICE, OTHER, 'cmb_fight001', 'cbt_vex00001']) expect(text).not.toContain(secret);
    const c = read(text);
    expect(c).not.toHaveProperty('owner');
    expect(c).not.toHaveProperty('archived');
    expect(c.effects['eff_bless001']).toMatchObject({ cause: null, concentration: null, ends: null, duration: { rounds: 10, at: 'end' } });
  });

  it('gives each arrival ids of its own, so ending the concentration of one leaves the other', () => {
    const c = read(exported(adventurer(), HERO));
    const s = campaign();
    const twin = 'chr_arrived02';
    ok(s, 'importCharacter', importing(c));
    ok(s, 'importCharacter', importing(c, twin));
    const [effect] = Object.values(hero(s, ARRIVED).effects).filter((e) => e.concentration !== null);
    expect(effect).toMatchObject({ cause: { character: ARRIVED }, concentration: hero(s, ARRIVED).concentration?.id });
    expect(Object.keys(hero(s, ARRIVED).effects)).toContain(effect?.group);
    ok(s, 'endConcentration', { character: ARRIVED });
    expect(Object.keys(hero(s, ARRIVED).effects)).toHaveLength(1);
    expect(Object.keys(hero(s, twin).effects)).toHaveLength(2);
    expect(s.dm('importCharacter', importing(c)).reasons).toEqual([{ code: 'exists' }]);
  });

  it('is taken back by an undo', () => {
    const s = campaign();
    const fact = s.dm('importCharacter', importing(read(exported(withHero(), HERO))));
    ok(s, 'undo', { command: `${fact.command?.id.dev}/${fact.command?.id.nonce}` });
    expect(s.state.characters).toEqual({});
  });

  it('of an older format is converted', () => {
    const { effects: _e, overrides: _o, arms: _a, ...old } = characterFile([hero(withHero())]).characters[0] as CarriedCharacter;
    const text = JSON.stringify({ kind: 'export', format: 1, sv: 1, characters: [old] });
    expect(read(text)).toMatchObject({ name: 'Vex', effects: {}, overrides: {} });
    const s = campaign();
    expect(s.dm('importCharacter', importing(old, ARRIVED, 1)).status).toBe('accepted');
  });

  it('is named after the character', () => {
    expect(characterFileName('Élan the Grey/Fox')).toBe('elan-the-grey-fox.twentide.json');
    expect(characterFileName('***')).toBe('character.twentide.json');
  });

  it('that is something else says what it is', () => {
    const file = characterFile([hero(withHero())]);
    const problem = (value: unknown): unknown => readCharacterFile(typeof value === 'string' ? value : JSON.stringify(value)).problem;
    expect(problem(`\uFEFF${JSON.stringify(file)}`)).toBeNull();
    expect(problem('not json')).toBe('notExport');
    expect(problem([])).toBe('notExport');
    expect(problem({ kind: 'pack', format: 2 })).toBe('pack');
    expect(problem({ ...file, format: 3, entries: {} })).toBe('newer');
    expect(problem({ ...file, format: 1 })).toBeNull();
    expect(problem({ ...file, sv: STATE_SCHEMA_VERSION + 1 })).toBe('newer');
    expect(problem({ ...file, characters: [{ ...file.characters[0], exhaustion: 1.5 }] })).toBe('damaged');
    expect(problem({ ...file, characters: [] })).toBe('damaged');
    expect(problem({ ...file, entries: {} })).toBe('damaged');
  });
});

describe('a character of a file that is not right', () => {
  const good = (): CarriedCharacter => characterFile([hero(withHero())]).characters[0] as CarriedCharacter;
  const cls = { class: WARLOCK, subclass: null, levels: 1, hpRolls: [8] };

  it.each<[string, Record<string, unknown>]>([
    ['a field nobody knows', { wings: 2 }],
    ['an owner', { owner: ALICE }],
    ['damage below zero', { hp: { damage: -5, temp: 0, bonusMax: 0 } }],
    ['no class', { classes: [] }],
    ['a class twice', { classes: [cls, cls] }],
    ['fewer rolls than levels', { classes: [{ ...cls, levels: 3 }] }],
    ['a class that is a species', { classes: [{ ...cls, class: 'srd52:species/human' }] }],
    ['a spell that is an item', { spells: { [WARLOCK]: { cantrips: { 'srd52:item/dagger': {} }, known: {}, prepared: {} } } }],
    ['a name too long', { name: 'x'.repeat(101) }],
    ['an id of another shape', { id: '__proto__' }],
  ])('is refused: %s', (_what, wrong) => {
    const s = campaign();
    expect(s.dm('importCharacter', importing({ ...good(), ...wrong })).reasons).toEqual([{ code: 'badFile' }]);
    expect(s.state.characters).toEqual({});
  });

  it('is refused past the length a command carries', () => {
    const inventory = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`itm_${String(i).padStart(8, '0')}`, { entry: 'srd52:item/dagger', shownAs: null, quantity: 1, charges: 0, equipped: false, attuned: false }]));
    expect(campaign().dm('importCharacter', importing({ ...good(), inventory })).reasons).toEqual([{ code: 'badFile' }]);
  });

  it('names the content the campaign lacks, and rolls above the hit die are refused', () => {
    const s = campaign();
    const away = { ...good(), species: 'far:species/mothfolk', conditions: { 'far:condition/dusty': {} } };
    expect(s.dm('importCharacter', importing(away)).reasons).toEqual([{ code: 'missingContent', params: { ids: 'far:condition/dusty, far:species/mothfolk' } }]);
    expect(s.dm('importCharacter', importing({ ...good(), classes: [{ ...cls, hpRolls: [12] }] })).reasons).toEqual([{ code: 'invalidHp' }]);
  });

  it('breaks rules as any other: the exception is recorded, and a pick that no longer counts does not keep it out', () => {
    const s = campaign();
    const choices = { 'srd52:class/warlock/warlock-proficiency-1': ['skill:arcana', 'skill:stealth'] };
    const fact = s.dm('importCharacter', importing({ ...good(), choices }));
    expect(fact).toMatchObject({ status: 'accepted', exceptions: ['invalidChoice'] });
    expect(s.dm('importCharacter', importing({ ...good(), classes: [{ ...cls, levels: 20, hpRolls: Array(20).fill(8) }, { class: 'srd52:class/bard', subclass: null, levels: 1, hpRolls: [8] }] }, 'chr_toohigh01')).status).toBe('rejected');
  });
});

describe('a player who imports a character', () => {
  it('waits for the DM, and then plays it', () => {
    const s = campaign();
    const asked = s.send(alice, 'importCharacter', importing(read(exported(withHero(), HERO))));
    expect(asked).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    ok(s, 'approve', { command: `${asked.command?.id.dev}/${asked.command?.id.nonce}` });
    expect(hero(s, ARRIVED).owner).toBe(ALICE);
    expect(aliceView(s).me.characters).toEqual([ARRIVED]);
  });
});
