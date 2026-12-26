// Active effects, concentration and the DM's overrides through the pipeline.
import { describe, expect, it } from 'vitest';
import { anchor, hasEnded, MAX_EFFECTS } from '../src/commands/active.ts';
import { srdEngine, toRules, type Combat } from '../src/index.ts';
import { alice, bob, BOB, HERO, packs, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const MAGE_ARMOR = 'srd52:spell/mage-armor';
const BLESS = 'srd52:spell/bless';

const effect = (source: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  source,
  cause: null,
  concentration: false,
  duration: null,
  lasts: 'longRest',
  ...extra,
});

const entry = (id: string, extra: Record<string, unknown> = {}) => ({ kind: 'entry', entry: id, ...extra });
const blessDie = { kind: 'die', entry: BLESS, die: 4, sign: 1, on: ['attack', 'save'], spent: false };

const hero = (s: Session) => {
  const c = s.state.characters[HERO];
  if (!c) throw new Error('no hero');
  return c;
};

/** Vex (Alice's warlock) and Sef, Bob's cleric. */
function party(): Session {
  const s = withHero();
  s.dm('createCharacter', {
    id: CLERIC,
    name: 'Sef',
    species: 'srd52:species/elf',
    background: 'srd52:background/acolyte',
    abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 12 },
    class: 'srd52:class/cleric',
  });
  s.dm('assignCharacter', { character: CLERIC, person: BOB });
  return s;
}

/** Sef concentrating on Bless, held on Vex and on Sef. */
function blessed(): Session {
  const s = party();
  expect(s.send(bob, 'startConcentration', { character: CLERIC, spell: BLESS, id: 'con_bless001' }).status).toBe('accepted');
  const fact = s.dm('addEffect', {
    targets: { [HERO]: 'eff_bless002', [CLERIC]: 'eff_bless001' },
    effect: effect(blessDie, { cause: { character: CLERIC }, concentration: true, duration: { rounds: 10, at: 'start' }, lasts: 'removed' }),
    combat: null,
  });
  expect(fact.status).toBe('accepted');
  return s;
}

it('puts on a character as many effects as it may have, whoever adds them, until one ends', () => {
  const s = party();
  const add = (n: number, targets: readonly string[] = [HERO]) =>
    s.dm('addEffect', { targets: Object.fromEntries(targets.map((c, i) => [c, `eff_many${n}x${i}`])), effect: effect(entry(MAGE_ARMOR), { lasts: 'removed' }), combat: null });
  for (let n = 0; n < MAX_EFFECTS; n++) expect(add(n).status).toBe('accepted');
  expect(add(999)).toMatchObject({ status: 'rejected', reasons: [{ code: 'tooManyEffects' }] });
  expect(add(998, [CLERIC, HERO]).status).toBe('rejected');
  expect(Object.keys(s.state.characters[CLERIC]?.effects ?? {})).toEqual([]);
  expect(add(997, [CLERIC]).status).toBe('accepted');
  s.dm('endEffect', { character: HERO, effect: 'eff_many0x0' });
  expect(add(996).status).toBe('accepted');
});

describe('effects on the sheet', () => {
  it('counts Mage Armor while it lasts, and a long rest ends it', () => {
    const s = withHero();
    expect(s.sheet(HERO).armorClass).toBe(12);
    s.dm('addEffect', { targets: { [HERO]: 'eff_armor001' }, effect: effect(entry(MAGE_ARMOR)), combat: null });
    expect(s.sheet(HERO).armorClass).toBe(15);
    expect(hero(s).effects['eff_armor001']).toMatchObject({ addedBy: expect.any(String), group: 'eff_armor001', ends: null });
    s.send(alice, 'longRest', { character: HERO });
    expect(hero(s).effects).toEqual({});
    expect(s.sheet(HERO).armorClass).toBe(12);
  });

  it('counts the same spell once, and keeps effects that last until removed through a rest', () => {
    const s = withHero();
    s.dm('addEffect', { targets: { [HERO]: 'eff_faith001' }, effect: effect(entry('srd52:spell/shield-of-faith')), combat: null });
    s.dm('addEffect', { targets: { [HERO]: 'eff_faith002' }, effect: effect(entry('srd52:spell/shield-of-faith'), { lasts: 'removed' }), combat: null });
    expect(s.sheet(HERO).armorClass).toBe(14);
    s.send(alice, 'longRest', { character: HERO });
    expect(Object.keys(hero(s).effects)).toEqual(['eff_faith002']);
  });

  it('puts Magic Weapon on the weapon, whoever cast it', () => {
    const s = withHero();
    s.dm('addItem', { character: HERO, id: 'itm_dagger01', item: 'srd52:item/dagger', quantity: 1 });
    s.send(alice, 'equip', { character: HERO, instance: 'itm_dagger01' });
    const before = s.sheet(HERO).attacks.find((a) => a.source === 'srd52:item/dagger');
    s.dm('addEffect', { targets: { [HERO]: 'eff_weapon01' }, effect: effect(entry('srd52:spell/magic-weapon', { level: 3, instance: 'itm_dagger01' })), combat: null });
    const after = s.sheet(HERO).attacks.find((a) => a.source === 'srd52:item/dagger');
    expect(after?.attackBonus).toBe((before?.attackBonus ?? 0) + 2);
    expect(after?.magical).toBe(true);
  });

  it('lowers speed with exhaustion, which the sheet ignored before', () => {
    const s = withHero();
    expect(s.sheet(HERO).speed).toBe(30);
    s.send(alice, 'setExhaustion', { character: HERO, level: 2 });
    expect(s.sheet(HERO).speed).toBe(20);
  });

  it('takes a number apart into what it is made of', () => {
    const s = withHero();
    s.dm('addEffect', { targets: { [HERO]: 'eff_armor001' }, effect: effect(entry(MAGE_ARMOR)), combat: null });
    const ac = srdEngine.explain(toRules(hero(s)), packs, { kind: 'ac' });
    expect(ac?.total).toBe(15);
    expect(ac?.forced).toBe(false);
    expect(ac?.parts.reduce((sum, p) => sum + p.value, 0)).toBe(15);
  });
});

describe('who may put an effect', () => {
  it('a player asks the DM for an effect written by hand: it is an override', () => {
    const s = withHero();
    const bonus = effect({ kind: 'custom', name: 'Blessing of the shrine', note: '', changes: [{ kind: 'modifier', target: 'ac', value: 2 }] }, { cause: { character: HERO }, lasts: 'removed' });
    const asked = s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_shrine01' }, effect: bonus, combat: null });
    expect(asked.status).toBe('pending');
    expect(asked.reasons).toEqual([{ code: 'permission' }]);
    expect(s.dm('addEffect', { targets: { [HERO]: 'eff_shrine02' }, effect: bonus, combat: null }).status).toBe('accepted');
    expect(s.sheet(HERO).armorClass).toBe(14);
    // Ending what the DM put is an override too.
    expect(s.send(alice, 'endEffect', { character: HERO, effect: 'eff_shrine02' }).status).toBe('pending');
  });

  it('a player names only a character of their own as the cause', () => {
    const s = party();
    const hex = effect(entry('srd52:spell/hex'));
    expect(s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_hex00001' }, effect: hex, combat: null }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_hex00001' }, effect: { ...hex, cause: { character: CLERIC } }, combat: null }).reasons).toEqual([
      { code: 'permission' },
    ]);
    expect(s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_hex00001' }, effect: { ...hex, cause: { character: HERO } }, combat: null }).status).toBe('accepted');
  });

  it("waits for the DM when the cause does not have the spell it puts", () => {
    const s = withHero();
    const fact = s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_armor001' }, effect: effect(entry(MAGE_ARMOR), { cause: { character: HERO } }), combat: null });
    expect(fact.status).toBe('pending');
    expect(fact.exceptions).toEqual(['effectSource']);
  });

  it('refuses an effect from a fight that is over', () => {
    const s = withHero();
    expect(s.dm('addEffect', { targets: { [HERO]: 'eff_armor001' }, effect: effect(entry(MAGE_ARMOR)), combat: 'fight_old' }).reasons).toEqual([{ code: 'staleCombat' }]);
  });
});

describe('concentration', () => {
  it('holds an effect on several characters as one casting, ended together', () => {
    const s = blessed();
    expect(hero(s).effects['eff_bless002']).toMatchObject({ group: 'eff_bless001', concentration: 'con_bless001' });
    expect(s.dm('endEffect', { group: 'eff_bless001' }).status).toBe('accepted');
    expect(hero(s).effects).toEqual({});
    expect(s.state.characters[CLERIC]?.effects).toEqual({});
  });

  it('ends everything it holds when it ends, on every character, without waiting for the DM', () => {
    const s = blessed();
    const ended = s.send(bob, 'endConcentration', { character: CLERIC });
    expect(ended.status).toBe('accepted');
    expect(hero(s).effects).toEqual({});
    expect(s.state.characters[CLERIC]?.concentration).toBeNull();
  });

  it('ends what one casting holds when another begins, even of the same spell', () => {
    const s = blessed();
    s.send(bob, 'startConcentration', { character: CLERIC, spell: BLESS, id: 'con_bless002' });
    expect(hero(s).effects).toEqual({});
  });

  it('holds an effect only when its cause concentrates on that spell', () => {
    const s = party();
    const held = effect(blessDie, { cause: { character: CLERIC }, concentration: true });
    expect(s.dm('addEffect', { targets: { [HERO]: 'eff_bless002' }, effect: held, combat: null }).reasons).toEqual([{ code: 'notConcentrating' }]);
  });

  it('does not bring back on undo an effect whose concentration has ended', () => {
    const s = party();
    s.send(bob, 'startConcentration', { character: CLERIC, spell: BLESS, id: 'con_bless001' });
    s.dm('addEffect', { targets: { [HERO]: 'eff_bless002' }, effect: effect(blessDie, { cause: { character: CLERIC }, concentration: true }), combat: null });
    const rest = s.send(alice, 'longRest', { character: HERO });
    expect(hero(s).effects).toEqual({});
    s.send(bob, 'endConcentration', { character: CLERIC });
    const undone = s.send(alice, 'undo', { command: rest.command ? `${rest.command.id.dev}/${rest.command.id.nonce}` : '' });
    expect(undone.status).toBe('accepted');
    expect(undone.reasons).toEqual([{ code: 'capped' }]);
    expect(hero(s).effects).toEqual({});
  });
});

describe('dice', () => {
  it('a die used up by one roll leaves when used; one that lasts does not', () => {
    const s = blessed();
    s.dm('addEffect', {
      targets: { [HERO]: 'eff_inspire1' },
      effect: effect({ kind: 'die', entry: 'srd52:feature/bard-bardic-inspiration', die: 6, sign: 1, on: ['attack', 'save', 'check'], spent: true }),
      combat: null,
    });
    expect(s.send(alice, 'useEffectDie', { character: HERO, effect: 'eff_bless002' }).reasons).toEqual([{ code: 'notSpent' }]);
    expect(s.send(alice, 'useEffectDie', { character: HERO, effect: 'eff_inspire1' }).status).toBe('accepted');
    expect(Object.keys(hero(s).effects)).toEqual(['eff_bless002']);
  });
});

describe('dice the rules do not give', () => {
  const die = (more: object = {}) => effect({ ...blessDie, ...more }, { cause: { character: CLERIC }, lasts: 'removed' });
  const give = (s: Session, more: object = {}, id = 'eff_bless001') => s.send(bob, 'addEffect', { targets: { [CLERIC]: id }, effect: die(more), combat: null });
  /** Where nobody asks whether Sef has Bless: only the die is looked at. */
  const ready = (): Session => {
    const s = party();
    expect(s.dm('setHouseRule', { rule: 'effectSource', allow: true }).status).toBe('accepted');
    return s;
  };

  it('pass when they are what the spell says', () => {
    expect(give(ready()).status).toBe('accepted');
  });

  it('wait for the DM when bigger, against, or on other rolls', () => {
    for (const more of [{ die: 12 }, { sign: -1 }, { on: ['check'] }]) {
      const fact = give(ready(), more);
      expect(fact.status).toBe('pending');
      expect(fact.exceptions).toEqual(['effectDiffers']);
    }
  });

  it("follow the sheet for a bard's inspiration, which grows", () => {
    const s = party();
    const bard = 'chr_bard0001';
    s.dm('createCharacter', { id: bard, name: 'Lio', species: 'srd52:species/elf', background: 'srd52:background/acolyte', abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 10, cha: 16 }, class: 'srd52:class/bard' });
    s.dm('assignCharacter', { character: bard, person: BOB });
    s.dm('setPermissions', { category: 'play', scope: 'others', value: 'yes' });
    const inspire = (faces: number, id: string) =>
      s.send(bob, 'addEffect', { targets: { [bard]: id }, effect: effect({ kind: 'die', entry: 'srd52:feature/bard-bardic-inspiration', die: faces, sign: 1, on: ['check'], spent: true }, { cause: { character: bard } }), combat: null });
    expect(inspire(8, 'eff_inspire1')).toMatchObject({ status: 'pending', exceptions: ['effectDiffers'] });
    expect(inspire(6, 'eff_inspire2').status).toBe('accepted');
  });

  it('count at once and are marked for the DM alone where the table does without the rule', () => {
    const s = ready();
    s.dm('setHouseRule', { rule: 'effectDiffers', allow: true });
    const fact = give(s, { die: 12 });
    expect(fact).toMatchObject({ status: 'accepted', reasons: expect.arrayContaining([{ code: 'houseRule', params: { rule: 'effectDiffers' } }]) });
  });
});

describe('overrides', () => {
  it('a fixed value replaces the base, and active effects still add on top', () => {
    const s = withHero();
    expect(s.send(alice, 'setOverride', { character: HERO, key: 'ac', value: 19 }).status).toBe('pending');
    expect(s.dm('setOverride', { character: HERO, key: 'ac', value: 19 }).status).toBe('accepted');
    expect(hero(s).overrides['ac']).toEqual({ value: 19, computed: 12 });
    expect(s.sheet(HERO).armorClass).toBe(19);
    s.dm('addEffect', { targets: { [HERO]: 'eff_faith001' }, effect: effect(entry('srd52:spell/shield-of-faith')), combat: null });
    expect(s.sheet(HERO).armorClass).toBe(21);
    expect(s.sheet(HERO).overridden['ac']).toEqual({ value: 19, computed: 12 });
    expect(srdEngine.explain(toRules(hero(s)), packs, { kind: 'ac' })).toMatchObject({ total: 21, forced: true });
    s.dm('setOverride', { character: HERO, key: 'ac', value: null });
    expect(s.sheet(HERO).armorClass).toBe(14);
  });

  it('a forced score flows into what derives from it', () => {
    const s = withHero();
    s.dm('setOverride', { character: HERO, key: 'ability.str', value: 20 });
    const sheet = s.sheet(HERO);
    expect(sheet.abilities.str).toEqual({ score: 20, modifier: 5 });
    expect(sheet.saves.str.bonus).toBe(5);
    expect(sheet.skills.find((k) => k.id === 'srd52:skill/athletics')?.bonus).toBe(5);
    expect(sheet.overridden['ability.str']).toEqual({ value: 20, computed: 8 });
  });

  it('warns when the computation under a fixed value changes, without holding up the command that changed it', () => {
    const s = withHero();
    s.dm('setOverride', { character: HERO, key: 'ac', value: 19 });
    s.dm('addItem', { character: HERO, id: 'itm_leather1', item: 'srd52:item/leather-armor', quantity: 1 });
    expect(s.send(alice, 'equip', { character: HERO, instance: 'itm_leather1' }).status).toBe('accepted');
    expect(s.sheet(HERO).warnings).toContainEqual({ code: 'overrideStale', params: { key: 'ac', was: 12, now: 13 } });
  });

  it('refuses a key it does not know and a value out of range', () => {
    const s = withHero();
    expect(s.dm('setOverride', { character: HERO, key: 'attack.itm_x', value: 5 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('setOverride', { character: HERO, key: 'ability.str', value: 40 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('setOverride', { character: HERO, key: 'spellDc.srd52:class/warlock', value: 15 }).status).toBe('accepted');
  });
});

describe('durations in a fight', () => {
  const combat: Combat = {
    id: 'fight1',
    round: 2,
    turn: 'cmb_goblin',
    order: ['cmb_vex', 'cmb_goblin'],
    combatants: {
      cmb_vex: { kind: 'character', character: HERO, initiative: 15, reveal: 'name' },
      cmb_goblin: { kind: 'monster', monster: 'srd52:monster/goblin', name: 'Goblin', initiative: 12, ac: null, maxHp: null, damage: 0, conditions: {}, reveal: 'name' },
    },
    timers: {},
  };

  it('are anchored on the turn of their cause, or the current one', () => {
    expect(anchor(combat, { character: HERO }, { rounds: 10, at: 'start' })).toEqual({ combat: 'fight1', round: 12, turn: 'cmb_vex', at: 'start' });
    expect(anchor(combat, null, { rounds: 1, at: 'end' })).toEqual({ combat: 'fight1', round: 3, turn: 'cmb_goblin', at: 'end' });
  });

  it('count the turns of their cause, this round\'s too when it is still to come', () => {
    const before = { ...combat, order: ['cmb_goblin', 'cmb_vex'] };
    const by = { character: HERO };
    expect(anchor(before, by, { rounds: 1, at: 'start' })).toMatchObject({ round: 2, turn: 'cmb_vex' });
    expect(anchor(before, by, { rounds: 1, at: 'end' })).toMatchObject({ round: 2, turn: 'cmb_vex' });
    expect(anchor(before, by, { rounds: 10, at: 'start' })).toMatchObject({ round: 11, turn: 'cmb_vex' });
    expect(anchor({ ...before, turn: 'cmb_vex' }, by, { rounds: 1, at: 'start' })).toMatchObject({ round: 3 });
  });

  it('end at the start or the end of that turn, or once its round is past', () => {
    const ends = { combat: 'fight1', round: 3, turn: 'cmb_vex', at: 'start' as const };
    expect(hasEnded(ends, 3, 'cmb_goblin', 'cmb_vex')).toBe(true);
    expect(hasEnded(ends, 2, 'cmb_goblin', 'cmb_vex')).toBe(false);
    expect(hasEnded({ ...ends, at: 'end' }, 3, 'cmb_goblin', 'cmb_vex')).toBe(false);
    expect(hasEnded({ ...ends, at: 'end' }, 3, 'cmb_vex', 'cmb_goblin')).toBe(true);
    expect(hasEnded(ends, 4, null, 'cmb_goblin')).toBe(true);
  });
});
