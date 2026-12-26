// The initiative order, its turns and the durations they end.
import { describe, expect, it } from 'vitest';
import { placed } from '../src/commands/combat.ts';
import type { Combat, Fact } from '../src/index.ts';
import { alice, aliceView, bob, BOB, HERO, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const FIGHT = 'cmb_fight001';
const VEX = 'cbt_vex00001';
const SEF = 'cbt_sef00001';
const GOBLIN = 'cbt_goblin01';
const BLESS = 'srd52:spell/bless';

const keyOf = (f: Fact): string => (f.command ? `${f.command.id.dev}/${f.command.id.nonce}` : '');

/** Vex (Alice), Sef (Bob) and a goblin in a fight still rolling initiative. */
function fight(): Session {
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
  const started = s.dm('startCombat', {
    combat: FIGHT,
    combatants: [
      { kind: 'character', id: VEX, character: HERO },
      { kind: 'character', id: SEF, character: CLERIC },
      { kind: 'monster', id: GOBLIN, name: 'Goblin', monster: 'srd52:monster/goblin-warrior', reveal: 'name' },
    ],
  });
  expect(started.status).toBe('accepted');
  return s;
}

const combat = (s: Session): Combat => {
  if (!s.state.combat) throw new Error('no fight');
  return s.state.combat;
};

/** Initiative Vex 15, goblin 12, Sef 8, and round 1 opened on Vex. */
function rolled(): Session {
  const s = fight();
  s.send(alice, 'setInitiative', { combat: FIGHT, combatant: VEX, value: 15 });
  s.send(bob, 'setInitiative', { combat: FIGHT, combatant: SEF, value: 8 });
  s.dm('setInitiative', { combat: FIGHT, combatant: GOBLIN, value: 12 });
  expect(s.dm('nextTurn', { combat: FIGHT, from: null }).status).toBe('accepted');
  return s;
}

const blessOn = (s: Session, id: string, rounds: number, at: 'start' | 'end') =>
  s.dm('addEffect', {
    targets: { [HERO]: id },
    effect: { source: { kind: 'entry', entry: BLESS }, cause: { character: CLERIC }, concentration: false, duration: { rounds, at }, lasts: 'removed' },
    combat: FIGHT,
  });

const c = (initiative: number | null) => ({ kind: 'character' as const, character: 'chr_x', initiative, reveal: 'name' as const });

const effects = (s: Session) => s.state.characters[HERO]?.effects ?? {};

describe('the order', () => {
  it('starts in round 0 with no turn, and every initiative still to roll', () => {
    const s = fight();
    expect(combat(s)).toMatchObject({ id: FIGHT, round: 0, turn: null, order: [VEX, SEF, GOBLIN] });
    expect(combat(s).combatants[GOBLIN]).toMatchObject({ kind: 'monster', initiative: null, damage: 0, reveal: 'name' });
    expect(s.dm('startCombat', { combat: 'cmb_fight002', combatants: [] }).reasons).toEqual([{ code: 'combatOn' }]);
  });

  it('places by initiative: a tie after the others, no initiative last', () => {
    const combatants = { a: c(15), b: c(12), d: c(null), n: c(12) };
    expect(placed(['a', 'b', 'd'], combatants, 'n', 12)).toEqual(['a', 'b', 'n', 'd']);
    expect(placed(['a', 'b', 'd'], combatants, 'n', 20)).toEqual(['n', 'a', 'b', 'd']);
    expect(placed(['n', 'a', 'b'], combatants, 'n', null)).toEqual(['a', 'b', 'n']);
  });

  it('lets a player set only their own initiative', () => {
    const s = fight();
    expect(s.send(alice, 'setInitiative', { combat: FIGHT, combatant: VEX, value: 15 }).status).toBe('accepted');
    expect(s.send(alice, 'setInitiative', { combat: FIGHT, combatant: SEF, value: 20 }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'setInitiative', { combat: FIGHT, combatant: GOBLIN, value: 1 }).reasons).toEqual([{ code: 'permission' }]);
    expect(combat(s).order).toEqual([VEX, SEF, GOBLIN]);
  });

  it('rolls a d20 with the sheet bonus for a character, the given one for a monster', () => {
    const s = fight();
    const vex = s.send(alice, 'setInitiative', { combat: FIGHT, combatant: VEX, roll: {} });
    const d20 = vex.rolls?.[0]?.results[0] ?? 0;
    expect(vex.rolls).toEqual([{ expr: '1d20', results: [d20], source: 'table' }]);
    expect(combat(s).combatants[VEX]?.initiative).toBe(d20 + s.sheet(HERO).initiative);
    const goblin = s.dm('setInitiative', { combat: FIGHT, combatant: GOBLIN, roll: { bonus: 2 } });
    expect(combat(s).combatants[GOBLIN]?.initiative).toBe((goblin.rolls?.[0]?.results[0] ?? 0) + 2);
  });

  it('lets the DM move a combatant to settle a tie', () => {
    const s = rolled();
    expect(s.dm('moveCombatant', { combat: FIGHT, combatant: SEF, before: VEX }).status).toBe('accepted');
    expect(combat(s).order).toEqual([SEF, VEX, GOBLIN]);
    s.dm('moveCombatant', { combat: FIGHT, combatant: SEF, before: null });
    expect(combat(s).order).toEqual([VEX, GOBLIN, SEF]);
    expect(s.send(alice, 'moveCombatant', { combat: FIGHT, combatant: VEX, before: null }).reasons).toEqual([{ code: 'permission' }]);
  });

  it('adds a monster with no entry, and refuses one the packs do not hold', () => {
    const s = rolled();
    const owlbear = { kind: 'monster', id: 'cbt_owlbear1', name: 'Owlbear', monster: null, reveal: 'hidden' };
    expect(s.dm('addCombatant', { combat: FIGHT, combatant: owlbear, initiative: 13 }).status).toBe('accepted');
    expect(combat(s).order).toEqual([VEX, 'cbt_owlbear1', GOBLIN, SEF]);
    const fake = { ...owlbear, id: 'cbt_fake0001', monster: 'srd52:monster/nothing' };
    expect(s.dm('addCombatant', { combat: FIGHT, combatant: fake, initiative: null }).reasons).toEqual([{ code: 'unknownContent' }]);
    const twice = { kind: 'character', id: 'cbt_vex00002', character: HERO };
    expect(s.dm('addCombatant', { combat: FIGHT, combatant: twice, initiative: null }).reasons).toEqual([{ code: 'exists' }]);
  });

  it('shows players neither a hidden monster nor its turn', () => {
    const s = rolled();
    s.dm('revealMonster', { combat: FIGHT, combatant: GOBLIN, reveal: 'hidden' });
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    const seen = aliceView(s).combat;
    expect(seen?.order).toEqual([VEX, SEF]);
    expect(seen?.turn).toBe('hidden');
  });

  it('refuses a command for a fight that is over or absent', () => {
    const s = rolled();
    expect(s.dm('nextTurn', { combat: 'cmb_other001', from: VEX }).reasons).toEqual([{ code: 'staleCombat' }]);
    s.dm('endCombat', { combat: FIGHT });
    expect(s.state.combat).toBeNull();
    expect(s.dm('nextTurn', { combat: FIGHT, from: VEX }).reasons).toEqual([{ code: 'noCombat' }]);
  });
});

describe('turns', () => {
  it('opens round 1 on the first, and wraps into the next round', () => {
    const s = rolled();
    expect(combat(s)).toMatchObject({ round: 1, turn: VEX, order: [VEX, GOBLIN, SEF] });
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    s.dm('nextTurn', { combat: FIGHT, from: GOBLIN });
    expect(combat(s)).toMatchObject({ round: 1, turn: SEF });
    s.dm('nextTurn', { combat: FIGHT, from: SEF });
    expect(combat(s)).toMatchObject({ round: 2, turn: VEX });
  });

  it('refuses to pass a turn that has already passed', () => {
    const s = rolled();
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    expect(s.dm('nextTurn', { combat: FIGHT, from: VEX }).reasons).toEqual([{ code: 'staleTurn' }]);
    expect(combat(s).turn).toBe(GOBLIN);
  });

  it('lets a player end only the turn of their own character', () => {
    const s = rolled();
    expect(s.send(bob, 'endMyTurn', { combat: FIGHT, from: VEX }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'endMyTurn', { combat: FIGHT, from: VEX }).status).toBe('accepted');
    expect(s.dm('endMyTurn', { combat: FIGHT, from: GOBLIN }).reasons).toEqual([{ code: 'noCombatant' }]);
    s.dm('nextTurn', { combat: FIGHT, from: GOBLIN });
    expect(s.send(alice, 'endMyTurn', { combat: FIGHT, from: SEF }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'nextTurn', { combat: FIGHT, from: SEF }).reasons).toEqual([{ code: 'permission' }]);
  });

  it('passes the turn when the combatant whose turn it is leaves', () => {
    const s = rolled();
    s.dm('removeCombatant', { combat: FIGHT, combatant: VEX });
    expect(combat(s)).toMatchObject({ round: 1, turn: GOBLIN, order: [GOBLIN, SEF] });
    expect(combat(s).combatants[VEX]).toBeUndefined();
  });
});

describe('durations in a fight', () => {
  it('anchors at the first turn what was put while initiative was rolled', () => {
    const s = fight();
    blessOn(s, 'eff_bless001', 10, 'start');
    expect(effects(s)['eff_bless001']?.ends).toBeNull();
    s.send(alice, 'setInitiative', { combat: FIGHT, combatant: VEX, value: 15 });
    s.send(bob, 'setInitiative', { combat: FIGHT, combatant: SEF, value: 8 });
    s.dm('nextTurn', { combat: FIGHT, from: null });
    expect(effects(s)['eff_bless001']?.ends).toEqual({ combat: FIGHT, round: 10, turn: SEF, at: 'start' });
  });

  it('counts the first turn of who opens the fight as any other\'s', () => {
    const s = fight();
    const byVex = (id: string, rounds: number, at: 'start' | 'end', cause: object | null = { character: HERO }) =>
      s.dm('addEffect', {
        targets: { [HERO]: id },
        effect: { source: { kind: 'entry', entry: BLESS }, cause, concentration: false, duration: { rounds, at }, lasts: 'removed' },
        combat: FIGHT,
      });
    byVex('eff_shield01', 1, 'start');
    byVex('eff_turn0001', 1, 'end');
    byVex('eff_minute01', 10, 'start');
    byVex('eff_ruling01', 1, 'start', null);
    s.send(alice, 'setInitiative', { combat: FIGHT, combatant: VEX, value: 15 });
    const opened = s.dm('nextTurn', { combat: FIGHT, from: null });
    expect(combat(s)).toMatchObject({ round: 1, turn: VEX });
    // Until the start of Vex's next turn: it has just come.
    expect(effects(s)['eff_shield01']).toBeUndefined();
    expect(effects(s)['eff_turn0001']?.ends).toMatchObject({ round: 1, turn: VEX, at: 'end' });
    expect(effects(s)['eff_minute01']?.ends).toMatchObject({ round: 10, turn: VEX });
    // Nobody's: a round from now.
    expect(effects(s)['eff_ruling01']?.ends).toMatchObject({ round: 2, turn: VEX });
    s.dm('undo', { command: keyOf(opened) });
    expect(effects(s)['eff_shield01']?.ends).toBeNull();
  });

  it('ends at its caster\'s turn of this round what was cast as a reaction before it', () => {
    const s = rolled();
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    blessOn(s, 'eff_react001', 1, 'start');
    expect(effects(s)['eff_react001']).toBeDefined();
    s.dm('nextTurn', { combat: FIGHT, from: GOBLIN });
    expect(combat(s)).toMatchObject({ round: 1, turn: SEF });
    expect(effects(s)['eff_react001']).toBeUndefined();
  });

  it('closes at the end of a fight the concentrations the DM names, with what they hold, in one undo', () => {
    const s = rolled();
    s.dm('startConcentration', { character: CLERIC, spell: BLESS, id: 'con_bless001' });
    const held = (id: string, rounds: number) =>
      s.dm('addEffect', {
        targets: { [HERO]: id },
        effect: { source: { kind: 'entry', entry: BLESS }, cause: { character: CLERIC }, concentration: true, duration: { rounds, at: 'start' }, lasts: 'removed' },
        combat: FIGHT,
      });
    expect(held('eff_held0001', 10).status).toBe('accepted');
    expect(held('eff_held0002', 100).status).toBe('accepted');
    const kept = s.dm('endCombat', { combat: FIGHT });
    expect(s.state.characters[CLERIC]?.concentration?.id).toBe('con_bless001');
    expect(Object.keys(effects(s))).toEqual(['eff_held0002']);
    s.dm('undo', { command: keyOf(kept) });

    expect(s.dm('endCombat', { combat: FIGHT, concentrations: ['chr_nobody01'] }).reasons).toEqual([{ code: 'noCharacter' }]);
    // Vex holds none: nothing to close, and no reason to refuse.
    const ended = s.dm('endCombat', { combat: FIGHT, concentrations: [CLERIC, HERO] });
    expect(ended.status).toBe('accepted');
    expect(s.state.characters[CLERIC]?.concentration).toBeNull();
    expect(effects(s)).toEqual({});
    expect(s.dm('undo', { command: keyOf(ended) }).status).toBe('accepted');
    expect(s.state.characters[CLERIC]?.concentration?.id).toBe('con_bless001');
    expect(Object.keys(effects(s)).toSorted()).toEqual(['eff_held0001', 'eff_held0002']);
  });

  it('ends an effect at the end of its caster\'s next turn, and an undo brings it back', () => {
    const s = rolled();
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    s.dm('nextTurn', { combat: FIGHT, from: GOBLIN });
    blessOn(s, 'eff_short001', 1, 'end');
    expect(effects(s)['eff_short001']?.ends).toEqual({ combat: FIGHT, round: 2, turn: SEF, at: 'end' });
    s.send(bob, 'endMyTurn', { combat: FIGHT, from: SEF });
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    s.dm('nextTurn', { combat: FIGHT, from: GOBLIN });
    expect(effects(s)['eff_short001']).toBeDefined();
    // Bob's turn ends the effect on Alice's character: a consequence, not counted for his scope.
    const ended = s.send(bob, 'endMyTurn', { combat: FIGHT, from: SEF });
    expect(ended.status).toBe('accepted');
    expect(effects(s)['eff_short001']).toBeUndefined();
    expect(s.dm('undo', { command: keyOf(ended) }).status).toBe('accepted');
    expect(effects(s)['eff_short001']).toBeDefined();
    expect(combat(s)).toMatchObject({ round: 2, turn: SEF });
  });

  it('at the end of a fight drops the short effects, unanchors the long ones and keeps the rest', () => {
    const s = rolled();
    blessOn(s, 'eff_short001', 10, 'start');
    blessOn(s, 'eff_long0001', 100, 'start');
    s.dm('addEffect', {
      targets: { [HERO]: 'eff_armor001' },
      effect: { source: { kind: 'entry', entry: 'srd52:spell/mage-armor' }, cause: null, concentration: false, duration: null, lasts: 'longRest' },
      combat: FIGHT,
    });
    s.dm('endCombat', { combat: FIGHT });
    expect(Object.keys(effects(s)).toSorted()).toEqual(['eff_armor001', 'eff_long0001']);
    expect(effects(s)['eff_long0001']?.ends).toBeNull();
  });
});
