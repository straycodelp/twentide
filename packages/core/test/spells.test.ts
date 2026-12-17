// The spellbook: learning, preparing and casting through the pipeline.
import { describe, expect, it } from 'vitest';
import { commandKey, type Command, type Fact } from '../src/index.ts';
import { alice, bob, BOB, ALICE, HERO, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const WIZARD = 'chr_wizard01';
const CLERIC_CLASS = 'srd52:class/cleric';
const WIZARD_CLASS = 'srd52:class/wizard';
const BLESS = 'srd52:spell/bless';
const spell = (name: string): string => `srd52:spell/${name}`;
const key = (fact: Fact): string => commandKey(fact.command as Command);

function character(s: Session, id: string, cls: string, person: string): void {
  s.dm('createCharacter', {
    id,
    name: id,
    species: 'srd52:species/elf',
    background: 'srd52:background/acolyte',
    abilities: { str: 10, dex: 12, con: 14, int: 16, wis: 16, cha: 12 },
    class: cls,
  });
  s.dm('assignCharacter', { character: id, person });
}

/** Vex (Alice's warlock), Sef (Bob's cleric) and Ina (Alice's wizard). */
function party(): Session {
  const s = withHero();
  character(s, CLERIC, CLERIC_CLASS, BOB);
  character(s, WIZARD, WIZARD_CLASS, ALICE);
  return s;
}

const of = (s: Session, id: string) => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no ${id}`);
  return c;
};

const prepare = (s: Session, spells: readonly string[], by = bob) =>
  s.send(by, 'prepareSpells', { character: CLERIC, class: CLERIC_CLASS, add: spells.map(spell), remove: [] });

const cast = (extra: Record<string, unknown>) => ({
  character: CLERIC,
  class: CLERIC_CLASS,
  spell: BLESS,
  pay: { slot: 1 },
  concentration: null,
  effect: null,
  coins: null,
  combat: null,
  ...extra,
});

const blessEffect = { targets: { [HERO]: 'eff_bless002', [CLERIC]: 'eff_bless001' }, duration: { rounds: 10, at: 'start' }, lasts: 'removed' };
const bless = cast({ concentration: 'con_bless001', effect: blessEffect });

describe('learning and preparing', () => {
  it('prepares a day of spells in one command, in a section of the class', () => {
    const s = party();
    expect(prepare(s, ['bless', 'command']).status).toBe('accepted');
    expect(of(s, CLERIC).spells).toEqual({ [CLERIC_CLASS]: { cantrips: {}, known: {}, prepared: { [BLESS]: {}, [spell('command')]: {} } } });
    expect(s.sheet(CLERIC).spellcasting[0]?.ready).toEqual([BLESS, spell('command')]);
    expect(s.send(bob, 'prepareSpells', { character: CLERIC, class: CLERIC_CLASS, add: [], remove: [BLESS] }).status).toBe('accepted');
    expect(Object.keys(of(s, CLERIC).spells[CLERIC_CLASS]?.prepared ?? {})).toEqual([spell('command')]);
  });

  it('waits for the DM past the limit or off the list; the DM applies it with the exception', () => {
    const s = party();
    const many = prepare(s, ['bane', 'bless', 'command', 'cure-wounds', 'guiding-bolt']);
    expect(many).toMatchObject({ status: 'pending', reasons: [{ code: 'rules' }], exceptions: ['spellLimit'] });
    expect(prepare(s, ['magic-missile'])).toMatchObject({ status: 'pending', exceptions: ['spellNotOnList'] });
    const forced = s.dm('prepareSpells', { character: CLERIC, class: CLERIC_CLASS, add: [spell('magic-missile')], remove: [] });
    expect(forced).toMatchObject({ status: 'accepted', exceptions: ['spellNotOnList'] });
  });

  it('keeps cantrips apart, and refuses a list the class does not use or a class the character lacks', () => {
    const s = party();
    const learn = (extra: Record<string, unknown>) => s.send(bob, 'learnSpell', { character: CLERIC, class: CLERIC_CLASS, spell: spell('sacred-flame'), list: 'cantrips', ...extra });
    expect(learn({}).status).toBe('accepted');
    expect(learn({ spell: BLESS }).reasons).toEqual([{ code: 'wrongList' }]);
    expect(learn({ spell: BLESS, list: 'known' }).reasons).toEqual([{ code: 'wrongList' }]);
    expect(learn({ class: WIZARD_CLASS }).reasons).toEqual([{ code: 'notACaster' }]);
    expect(s.send(bob, 'prepareSpells', { character: CLERIC, class: CLERIC_CLASS, add: [BLESS], remove: [BLESS] }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('prepares a wizard from the book, and a spell out of the book is no longer prepared', () => {
    const s = party();
    const book = { character: WIZARD, class: WIZARD_CLASS, spell: spell('magic-missile'), list: 'known' };
    expect(s.send(alice, 'prepareSpells', { character: WIZARD, class: WIZARD_CLASS, add: [spell('magic-missile')], remove: [] }).exceptions).toEqual(['spellNotOnList']);
    expect(s.send(alice, 'learnSpell', book).status).toBe('accepted');
    expect(s.send(alice, 'prepareSpells', { character: WIZARD, class: WIZARD_CLASS, add: [spell('magic-missile')], remove: [] }).status).toBe('accepted');
    expect(s.send(alice, 'forgetSpell', book).status).toBe('accepted');
    expect(of(s, WIZARD).spells[WIZARD_CLASS]).toEqual({ cantrips: {}, known: {}, prepared: {} });
  });
});

describe('casting', () => {
  it('spends the slot, starts concentration and blesses an ally, as one command of the caster', () => {
    const s = party();
    prepare(s, ['bless']);
    const fact = s.send(bob, 'castSpell', bless);
    expect(fact.status).toBe('accepted');
    expect(of(s, CLERIC).slots.used).toEqual({ 1: 1 });
    expect(of(s, CLERIC).concentration).toEqual({ spell: BLESS, id: 'con_bless001' });
    expect(of(s, HERO).effects['eff_bless002']).toMatchObject({ source: { kind: 'entry', entry: BLESS, level: 1 }, cause: { character: CLERIC }, group: 'eff_bless001', concentration: 'con_bless001' });
    // Ending it is the play of the caster, and of the character it is on.
    expect(s.send(bob, 'endEffect', { character: HERO, effect: 'eff_bless002' }).status).toBe('accepted');
    expect(s.send(alice, 'endEffect', { character: CLERIC, effect: 'eff_bless001' }).status).toBe('pending');
    s.send(bob, 'castSpell', { ...bless, concentration: 'con_bless002', effect: { ...blessEffect, targets: { [HERO]: 'eff_bless003' } } });
    expect(s.send(alice, 'endEffect', { character: HERO, effect: 'eff_bless003' }).status).toBe('accepted');
  });

  it('undoes the whole casting at once', () => {
    const s = party();
    prepare(s, ['bless']);
    const fact = s.send(bob, 'castSpell', bless);
    expect(s.send(bob, 'undo', { command: key(fact) }).status).toBe('accepted');
    expect(of(s, CLERIC).slots.used).toEqual({ 1: 0 });
    expect(of(s, CLERIC).concentration).toBeNull();
    expect(of(s, HERO).effects).toEqual({});
  });

  it('ends the concentration it replaces', () => {
    const s = party();
    prepare(s, ['bless']);
    s.send(bob, 'castSpell', bless);
    expect(s.send(bob, 'castSpell', { ...bless, concentration: 'con_bless002', effect: null }).status).toBe('accepted');
    expect(of(s, HERO).effects).toEqual({});
    expect(of(s, CLERIC).concentration?.id).toBe('con_bless002');
  });

  it('waits for the DM when the spell is not ready', () => {
    const s = party();
    expect(s.send(bob, 'castSpell', bless)).toMatchObject({ status: 'pending', exceptions: ['spellNotReady'] });
    expect(s.dm('castSpell', bless)).toMatchObject({ status: 'accepted', exceptions: ['spellNotReady'] });
  });

  it('pays with a slot of the level or higher, while one is left', () => {
    const s = party();
    prepare(s, ['bless', 'command']);
    const command = (n: number) => s.send(bob, 'castSpell', cast({ spell: spell('command'), pay: { slot: n } }));
    expect(command(2).reasons).toEqual([{ code: 'noSlot' }]);
    expect(command(1).status).toBe('accepted');
    expect(command(1).status).toBe('accepted');
    expect(command(1).reasons).toEqual([{ code: 'noSlot' }]);
  });

  it('casts a cantrip for nothing, and a ritual from the book without a slot', () => {
    const s = party();
    s.send(bob, 'learnSpell', { character: CLERIC, class: CLERIC_CLASS, spell: spell('sacred-flame'), list: 'cantrips' });
    const flame = cast({ spell: spell('sacred-flame'), pay: null });
    expect(s.send(bob, 'castSpell', flame).status).toBe('accepted');
    expect(s.send(bob, 'castSpell', { ...flame, pay: { slot: 1 } }).reasons).toEqual([{ code: 'invalidArgs' }]);

    s.send(alice, 'learnSpell', { character: WIZARD, class: WIZARD_CLASS, spell: spell('detect-magic'), list: 'known' });
    const ritual = { character: WIZARD, class: WIZARD_CLASS, spell: spell('detect-magic'), pay: { ritual: true }, concentration: 'con_detect01', effect: null, coins: null, combat: null };
    expect(s.send(alice, 'castSpell', ritual).status).toBe('accepted');
    expect(of(s, WIZARD).slots.used).toEqual({});
    expect(s.send(bob, 'castSpell', cast({ pay: { ritual: true }, concentration: 'con_bless009' })).reasons).toEqual([{ code: 'notRitual' }]);
  });

  it('asks for concentration only for a spell that needs it', () => {
    const s = party();
    prepare(s, ['bless', 'command']);
    expect(s.send(bob, 'castSpell', cast({})).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.send(bob, 'castSpell', cast({ spell: spell('command'), concentration: 'con_cmd00001' })).reasons).toEqual([{ code: 'notConcentration' }]);
  });

  it('spends the coins of a costly component in the same command', () => {
    const s = party();
    s.send(alice, 'learnSpell', { character: WIZARD, class: WIZARD_CLASS, spell: spell('identify'), list: 'known' });
    const identify = { character: WIZARD, class: WIZARD_CLASS, spell: spell('identify'), pay: { slot: 1 }, concentration: null, effect: null, coins: { gp: 100 }, combat: null };
    expect(s.send(alice, 'castSpell', identify).reasons).toEqual([{ code: 'notEnoughCoins' }]);
    s.dm('gainCoins', { character: WIZARD, coins: { gp: 150 } });
    const fact = s.send(alice, 'castSpell', { ...identify, pay: { ritual: true } });
    expect(fact.status).toBe('accepted');
    expect(of(s, WIZARD).coins.gp).toBe(50);
    s.send(alice, 'undo', { command: key(fact) });
    expect(of(s, WIZARD).coins.gp).toBe(150);
  });

  it("refuses another player's character, and a class the caster lacks", () => {
    const s = party();
    prepare(s, ['bless']);
    expect(s.send(alice, 'castSpell', bless).status).not.toBe('accepted');
    expect(s.send(bob, 'castSpell', { ...bless, class: WIZARD_CLASS }).reasons).toEqual([{ code: 'notACaster' }]);
  });
});
