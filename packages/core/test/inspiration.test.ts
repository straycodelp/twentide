// Heroic Inspiration: the DM gives it, a player spends it, and a feature that gives it needs nobody.
import { describe, expect, it } from 'vitest';
import { commandKey, type Command, type Fact } from '../src/index.ts';
import { alice, ALICE, campaign, create, HERO, withHero, type Session } from './session.ts';

const FIGHTER = 'srd52:class/fighter';
const FIGHT = 'cmb_fight001';
const VEX = 'cbt_vex00001';
const GOBLIN = 'cbt_goblin01';

const mine = (s: Session, type: string): Fact => s.send(alice, type, { character: HERO });
const inspiration = (s: Session): number | undefined => s.state.characters[HERO]?.inspiration;

/** Vex as a dwarf fighter of `level`, a Champion from the 3rd, played by Alice. */
function champion(level: number): Session {
  const s = campaign();
  s.dm('createCharacter', create({ species: 'srd52:species/dwarf', class: FIGHTER }));
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  for (let at = 2; at <= level; at++) {
    s.dm('gainLevel', { character: HERO, class: FIGHTER });
    if (at === 3) s.dm('chooseSubclass', { character: HERO, class: FIGHTER, subclass: 'srd52:subclass/champion' });
  }
  return s;
}

/** A fight of Vex and a goblin; `vexFirst` opens round 1 on Vex, else on the goblin. */
function fighting(s: Session, vexFirst: boolean): Session {
  s.dm('startCombat', {
    combat: FIGHT,
    combatants: [
      { kind: 'character', id: VEX, character: HERO },
      { kind: 'monster', id: GOBLIN, name: 'Goblin', monster: 'srd52:monster/goblin-warrior', reveal: 'name' },
    ],
  });
  s.dm('setInitiative', { combat: FIGHT, combatant: VEX, value: vexFirst ? 15 : 5 });
  s.dm('setInitiative', { combat: FIGHT, combatant: GOBLIN, value: 10 });
  expect(s.dm('nextTurn', { combat: FIGHT, from: null }).status).toBe('accepted');
  return s;
}

describe('given and spent', () => {
  it('a player asks the DM for it and spends it alone; the DM gives it at once', () => {
    const s = withHero();
    expect(mine(s, 'gainInspiration')).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(inspiration(s)).toBe(0);
    expect(s.dm('gainInspiration', { character: HERO }).status).toBe('accepted');
    expect(inspiration(s)).toBe(1);
    expect(s.dm('gainInspiration', { character: HERO })).toMatchObject({ status: 'accepted', effects: [] });
    expect(mine(s, 'useInspiration')).toMatchObject({ status: 'accepted', effects: [{ op: 'add', path: ['characters', HERO, 'inspiration'], by: -1 }] });
    expect(mine(s, 'useInspiration')).toMatchObject({ status: 'accepted', effects: [] });
    expect(inspiration(s)).toBe(0);
  });
});

describe('a long rest', () => {
  it('gives it to a Human, once (Resourceful)', () => {
    const s = withHero();
    expect(mine(s, 'longRest').effects).toContainEqual({ op: 'add', path: ['characters', HERO, 'inspiration'], by: 1 });
    expect(inspiration(s)).toBe(1);
    mine(s, 'longRest');
    expect(inspiration(s)).toBe(1);
  });

  it('gives nothing to another species, nor a short rest to a Human', () => {
    const dwarf = champion(1);
    mine(dwarf, 'longRest');
    expect(inspiration(dwarf)).toBe(0);
    const human = withHero();
    mine(human, 'shortRest');
    expect(inspiration(human)).toBe(0);
  });
});

describe('a Champion of the 10th level (Heroic Warrior)', () => {
  it('gives it to themselves on their turn in a fight, without the DM', () => {
    const s = fighting(champion(10), true);
    expect(mine(s, 'gainInspiration').status).toBe('accepted');
    expect(inspiration(s)).toBe(1);
  });

  it('asks the DM off their turn, out of a fight, and before the 10th level', () => {
    expect(mine(fighting(champion(10), false), 'gainInspiration').status).toBe('pending');
    expect(mine(champion(10), 'gainInspiration').status).toBe('pending');
    expect(mine(fighting(champion(9), true), 'gainInspiration').status).toBe('pending');
  });

  it('takes it back alone once the turn has passed', () => {
    const s = fighting(champion(10), true);
    const gained = mine(s, 'gainInspiration');
    s.dm('nextTurn', { combat: FIGHT, from: VEX });
    expect(s.send(alice, 'undo', { command: commandKey(gained.command as Command) }).status).toBe('accepted');
    expect(inspiration(s)).toBe(0);
  });
});
