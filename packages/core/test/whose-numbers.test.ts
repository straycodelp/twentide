// An effect on somebody else is written in the words of who gives it ("your Charisma modifier"): its numbers are the
// giver's, kept on the effect when it is put. What is worn, and the base a spell changes, stay of who has it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { characterFile, commandKey, createHandlers, createRulesCheck, readCharacterFile, sheetOf, srdEngine, type ActiveEffect, type Character, type Fact } from '../src/index.ts';
import { alice, ALICE, aliceView, campaign, create, HERO, scores, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const OTHER = 'chr_other001';
const PALADIN = 'srd52:class/paladin';
const PROTECTION = 'srd52:feature/paladin-aura-of-protection';
const KEEN = 'table:species/keen';
const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));
const text = { en: { name: 'Test' } };
const ac = (value: number, more: object = {}) => ({ type: 'modifier', target: 'ac', value, ...more });
const when = (requires: object, value: number) => ({ type: 'when', requires, effects: [ac(value)] });
const entry = (kind: string, effects: object[], data: object = {}) => ({ kind, text, data, effects });
const ENTRIES = {
  proficient: entry('trait', [ac(0, { plus: 'proficiency' })]),
  late: entry('trait', [ac(4, { minLevel: 3 })]),
  oath: entry('feature', [ac(8, { minLevel: 2 })], { class: PALADIN, level: 1 }),
  seasoned: entry('trait', [when({ level: 3 }, 1), when({ classLevel: { class: PALADIN, level: 3 } }, 2), when({ not: { level: 4 } }, 4)]),
  asking: entry('trait', [when({ all: [{ level: 1 }, { has: KEEN }] }, 16), ac(1)]),
  armored: entry('trait', [ac(2, { plus: 'cha', when: 'wearingArmor' })]),
  plain: entry('trait', [ac(1)]),
};
const id = (name: keyof typeof ENTRIES): string => `table:${ENTRIES[name].kind}/${name}`;
const BLESSING = 'table:spell/blessing';
const table = {
  kind: 'pack', format: 2, id: 'table', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '1.0.0' }],
  entries: {
    ...Object.fromEntries(Object.entries(ENTRIES).map(([name, e]) => [`table:${e.kind}/${name}`, e])),
    [KEEN]: entry('species', [], { size: 'medium', speed: 30 }),
    [BLESSING]: entry('spell', [ac(0, { plus: 'cha' })], { level: 1, classes: [PALADIN] }),
  },
};
const packs = srdEngine.loadPacks([srd, table]);

const character = (s: Session, who: string): Character => {
  const c = s.state.characters[who];
  if (!c) throw new Error(`no character ${who}`);
  return c;
};
const sheet = (s: Session, who: string) => {
  const derived = sheetOf(srdEngine, packs, character(s, who));
  if (!derived) throw new Error('no sheet');
  return derived;
};
const accepted = { status: 'accepted' };
const keyOf = (fact: Fact): string => {
  if (!fact.command) throw new Error('no command');
  return commandKey(fact.command);
};
const paladin = (s: Session, who: string, cha: number, levels: number): void => {
  expect(s.dm('createCharacter', create({ id: who, name: who, species: KEEN, class: PALADIN, background: null, abilities: { ...scores, cha } }))).toMatchObject(accepted);
  for (let level = 2; level <= levels; level++) {
    expect(s.dm('gainLevel', { character: who, class: PALADIN, ...(level === 3 && { subclass: 'srd52:subclass/oath-of-devotion' }) })).toMatchObject(accepted);
  }
};
/** A paladin of Charisma 18, and an ally, a warlock of level 1 with Charisma 8. */
function party(levels = 3): Session {
  const s = campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));
  paladin(s, HERO, 18, levels);
  expect(s.dm('createCharacter', create({ id: ALLY, name: 'Sef', species: KEEN, background: null, abilities: { ...scores, cha: 8 } }))).toMatchObject(accepted);
  return s;
}
const give = (s: Session, source: string, effect: string, cause: string | null = HERO, target = ALLY): ActiveEffect => {
  const fact = s.dm('addEffect', {
    targets: { [target]: effect }, combat: null,
    effect: { source: { kind: 'entry', entry: source }, cause: cause === null ? null : { character: cause }, duration: null, lasts: 'removed', concentration: false },
  });
  expect(fact).toMatchObject(accepted);
  return character(s, target).effects[effect] as ActiveEffect;
};
/** What `source`, given by the hero, adds to the ally's armor class. */
const added = (s: Session, source: string, cause: string | null = HERO): number => {
  const before = sheet(s, ALLY).armorClass;
  give(s, source, 'eff_ally0001', cause);
  return sheet(s, ALLY).armorClass - before;
};

describe('the numbers of an effect on somebody else', () => {
  it("are the giver's: the Aura of Protection adds the paladin's Charisma", () => {
    const s = party(6);
    const before = sheet(s, ALLY).saves.wis.bonus;
    expect(give(s, PROTECTION, 'eff_ally0001').given).toEqual({ modifiers: { cha: 4 } });
    expect(sheet(s, ALLY).saves.wis.bonus).toBe(before + 4);
  });

  it("are the giver's for the proficiency bonus and for a spell", () => {
    expect(added(party(5), id('proficient'))).toBe(3);
    const s = party();
    expect(added(s, BLESSING)).toBe(4);
  });

  it("are the giver's for a level: of the class that gives the entry, or of the character", () => {
    expect(added(party(), id('late'))).toBe(4);
    expect(added(party(2), id('late'))).toBe(0);
    const s = party(2);
    expect(give(s, id('oath'), 'eff_ally0001').given).toEqual({ classLevels: { [PALADIN]: 2 } });
    expect(added(party(2), id('oath'))).toBe(8);
    expect(added(party(1), id('oath'))).toBe(0);
  });

  it("are the giver's for a `when` that asks only for levels; one that asks for more gives nothing", () => {
    expect(added(party(), id('seasoned'))).toBe(1 + 2 + 4);
    expect(added(party(2), id('seasoned'))).toBe(4);
    expect(added(party(4), id('seasoned'))).toBe(1 + 2);
    expect(added(party(), id('asking'))).toBe(1);
  });

  it('leave what is worn to who has the effect', () => {
    const s = party();
    expect(added(s, id('armored'))).toBe(0);
    const bare = sheet(s, ALLY).armorClass;
    s.dm('addItem', { character: ALLY, id: 'itm_leather1', item: 'srd52:item/leather-armor', quantity: 1 });
    s.dm('equip', { character: ALLY, instance: 'itm_leather1' });
    expect(sheet(s, ALLY).armorClass - bare).toBe(1 + 2 + 4);
  });

  it('follow the giver when it changes, in the same fact, and go back when the change is undone', () => {
    const s = party(6);
    give(s, PROTECTION, 'eff_ally0001');
    const before = sheet(s, ALLY).saves.wis.bonus;
    const raised = s.dm('setOverride', { character: HERO, key: 'ability.cha', value: 20 });
    expect(sheet(s, ALLY).saves.wis.bonus).toBe(before + 1);
    expect(s.dm('undo', { command: keyOf(raised) })).toMatchObject(accepted);
    expect(sheet(s, ALLY).saves.wis.bonus).toBe(before);
  });

  it("do not hold back the undo of the giver's change when the effect ended since", () => {
    const s = party(6);
    give(s, PROTECTION, 'eff_ally0001');
    const raised = s.dm('setOverride', { character: HERO, key: 'ability.cha', value: 20 });
    s.dm('endEffect', { character: ALLY, effect: 'eff_ally0001' });
    expect(s.dm('undo', { command: keyOf(raised) })).toMatchObject(accepted);
    expect(character(s, ALLY).effects).toEqual({});
  });

  it('do not hold back the undo of the effect when they changed since', () => {
    const s = party(6);
    const put = s.dm('addEffect', {
      targets: { [ALLY]: 'eff_ally0001' }, combat: null,
      effect: { source: { kind: 'entry', entry: PROTECTION }, cause: { character: HERO }, duration: null, lasts: 'removed', concentration: false },
    });
    s.dm('setOverride', { character: HERO, key: 'ability.cha', value: 20 });
    expect(s.dm('undo', { command: keyOf(put) })).toMatchObject(accepted);
    expect(character(s, ALLY).effects).toEqual({});
  });

  it('follow a giver whose player may not change the ally, without asking', () => {
    const s = party(6);
    s.dm('assignCharacter', { character: HERO, person: ALICE });
    s.dm('setPermissions', { category: 'advance', scope: 'mine', value: 'yes' });
    give(s, PROTECTION, 'eff_ally0001');
    s.dm('setOverride', { character: HERO, key: 'ability.cha', value: 20 });
    const back = s.send(alice, 'endEffect', { character: ALLY, effect: 'eff_ally0001' });
    expect(back.status).not.toBe('accepted');
    s.dm('setPermissions', { category: 'override', scope: 'mine', value: 'yes' });
    expect(s.send(alice, 'setOverride', { character: HERO, key: 'ability.cha', value: 18 })).toMatchObject(accepted);
    expect(character(s, ALLY).effects['eff_ally0001']?.given).toEqual({ modifiers: { cha: 4 } });
  });

  it('are none when no character gives it: the aura gives its minimum', () => {
    const s = party();
    const before = sheet(s, ALLY).saves.wis.bonus;
    expect(give(s, PROTECTION, 'eff_ally0001', null).given).toBeNull();
    expect(sheet(s, ALLY).saves.wis.bonus).toBe(before + 1);
    expect(added(party(), id('late'), null)).toBe(0);
  });

  it('count once from two givers, with the highest', () => {
    for (const order of [[HERO, OTHER], [OTHER, HERO]] as const) {
      const s = party(6);
      paladin(s, OTHER, 14, 6);
      const before = sheet(s, ALLY).saves.wis.bonus;
      give(s, PROTECTION, 'eff_ally0001', order[0]);
      give(s, PROTECTION, 'eff_ally0002', order[1]);
      expect(sheet(s, ALLY).saves.wis.bonus).toBe(before + 4);
    }
  });
});

describe('what is kept on the effect', () => {
  it('is nothing on who gives it, and nothing when the entry asks for no number', () => {
    const s = party(6);
    const before = sheet(s, HERO);
    expect(give(s, PROTECTION, 'eff_hero0001', HERO, HERO)).not.toHaveProperty('given');
    expect(sheet(s, HERO)).toEqual(before);
    expect(give(s, id('plain'), 'eff_ally0001')).not.toHaveProperty('given');
  });

  it("does not change who holds the entry: a paladin under another's stronger aura keeps their own", () => {
    const s = party(6);
    paladin(s, OTHER, 14, 6);
    const before = sheet(s, OTHER).saves.wis.bonus;
    give(s, PROTECTION, 'eff_other001', HERO, OTHER);
    expect(sheet(s, OTHER).saves.wis.bonus).toBe(before);
  });

  it('is kept on each target but the giver when a feature is used or a spell is cast', () => {
    const s = party(6);
    const effect = { targets: { [HERO]: 'eff_hero0001', [ALLY]: 'eff_ally0001' }, duration: null, lasts: 'longRest' };
    expect(s.dm('useFeature', { character: HERO, feature: PROTECTION, option: null, pay: true, keep: false, combat: null, effect })).toMatchObject(accepted);
    const cast = { targets: { [HERO]: 'eff_hero0002', [ALLY]: 'eff_ally0002' }, duration: null, lasts: 'longRest' };
    expect(s.dm('castSpell', { character: HERO, spell: BLESSING, class: PALADIN, pay: { slot: 1 }, concentration: null, effect: cast, coins: null, combat: null })).toMatchObject(accepted);
    for (const n of [1, 2]) {
      expect(character(s, HERO).effects[`eff_hero000${n}`]).not.toHaveProperty('given');
      expect(character(s, ALLY).effects[`eff_ally000${n}`]?.given).toEqual({ modifiers: { cha: 4 } });
    }
  });

  it("is absent on an effect saved before: it goes on with the ally's numbers", () => {
    const s = party();
    const before = sheet(s, ALLY).armorClass;
    const { given: _given, ...old } = give(s, BLESSING, 'eff_ally0001');
    const saved = { ...character(s, ALLY), effects: { eff_ally0001: old } };
    expect(sheetOf(srdEngine, packs, saved)?.armorClass).toBe(before - 1);
  });

  it('reaches the player of the ally, and goes with them into a file', () => {
    const s = party();
    give(s, BLESSING, 'eff_ally0001');
    s.dm('assignCharacter', { character: ALLY, person: ALICE });
    const given = { modifiers: { cha: 4 } };
    expect((aliceView(s).characters[ALLY] as Character).effects['eff_ally0001']?.given).toEqual(given);
    const file = readCharacterFile(JSON.stringify(characterFile([character(s, ALLY)])));
    if (file.problem !== null) throw new Error(file.problem);
    const arrived = file.characters[0] as Character;
    expect(Object.values(arrived.effects)[0]).toMatchObject({ cause: null, given });
    expect(sheetOf(srdEngine, packs, arrived)?.armorClass).toBe(sheet(s, ALLY).armorClass);
  });

  it('is the table that says it: a command with numbers of its own is refused', () => {
    const s = party();
    s.dm('assignCharacter', { character: HERO, person: ALICE });
    const forged = {
      targets: { [HERO]: 'eff_hero0001' }, combat: null,
      effect: { source: { kind: 'entry', entry: BLESSING }, cause: { character: HERO }, duration: null, lasts: 'removed', concentration: false, given: { modifiers: { cha: 99 } } },
    };
    expect(s.send(alice, 'addEffect', forged).status).toBe('rejected');
  });
});
