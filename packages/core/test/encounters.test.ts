// Encounters: fights the DM prepares, one of which at a time goes into combat.
import { describe, expect, it } from 'vitest';
import { encountersOf, packUses, type Fact } from '../src/index.ts';
import { alice, aliceView, HERO, withHero, type Session } from './session.ts';

const MILL = 'enc_mill0001';
const CHAPEL = 'enc_chapel01';
const FIGHT = 'cmb_fight001';
const GOBLIN = 'srd52:monster/goblin-warrior';

const keyOf = (f: Fact): string => (f.command ? `${f.command.id.dev}/${f.command.id.nonce}` : '');
const goblins = (count = 3) => ({ name: 'Goblin', monster: GOBLIN, count, reveal: 'name' });
const ogre = { name: 'SECRET ogre', monster: null, count: 1, reveal: 'hidden' };

function prepared(): Session {
  const s = withHero();
  expect(s.dm('prepareEncounter', { encounter: MILL, name: 'SECRET mill', monsters: [goblins(), ogre] }).status).toBe('accepted');
  expect(s.dm('prepareEncounter', { encounter: CHAPEL, name: 'SECRET chapel', monsters: [] }).status).toBe('accepted');
  return s;
}

const launch = (s: Session, encounter: string, combat = FIGHT) =>
  s.dm('startCombat', {
    combat,
    encounter,
    combatants: [
      { kind: 'character', id: 'cbt_vex00001', character: HERO },
      { kind: 'monster', id: 'cbt_goblin01', name: 'Goblin 1', monster: GOBLIN, reveal: 'name' },
    ],
  });

describe('encounters', () => {
  it('are prepared, as many as the DM likes, and changed', () => {
    const s = prepared();
    expect(encountersOf(s.state).map((e) => [e.id, e.name, e.monsters.length])).toEqual([[CHAPEL, 'SECRET chapel', 0], [MILL, 'SECRET mill', 2]]);
    s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters: [goblins(5)] });
    expect(encountersOf(s.state).find((e) => e.id === MILL)).toEqual({ id: MILL, name: 'Mill', monsters: [{ ...goblins(5), ac: null, maxHp: null }], characters: [] });
  });

  it('keep the armor class and hit points the DM typed, and refuse what cannot be', () => {
    const s = withHero();
    const prepare = (monster: object) => s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters: [{ ...goblins(2), ...monster }] });
    expect(prepare({ ac: 15, maxHp: 10, reveal: 'band' }).status).toBe('accepted');
    expect(encountersOf(s.state)[0]?.monsters[0]).toMatchObject({ ac: 15, maxHp: 10, reveal: 'band' });
    expect(prepare({ maxHp: 0 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(prepare({ ac: -1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(prepare({ reveal: 'full' }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('are removed, and an undo brings them back', () => {
    const s = prepared();
    const removed = s.dm('removeEncounter', { encounter: MILL });
    expect(encountersOf(s.state).map((e) => e.id)).toEqual([CHAPEL]);
    expect(s.dm('removeEncounter', { encounter: MILL }).reasons).toEqual([{ code: 'noEncounter' }]);
    expect(s.dm('undo', { command: keyOf(removed) }).status).toBe('accepted');
    expect(encountersOf(s.state)).toHaveLength(2);
  });

  it('refuse an unknown monster, one that is not a monster, and more than fit in a fight', () => {
    const s = withHero();
    const prepare = (monsters: unknown[]) => s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters });
    expect(prepare([{ ...goblins(), monster: 'srd52:monster/none' }]).reasons).toEqual([{ code: 'unknownContent' }]);
    expect(prepare([{ ...goblins(), monster: 'srd52:spell/bless' }]).reasons).toEqual([{ code: 'unknownContent' }]);
    expect(prepare([goblins(0)]).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(prepare([goblins(20), goblins(20)]).status).toBe('accepted');
    expect(prepare([goblins(20), goblins(20), ogre]).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('go into combat one at a time, and stay prepared afterwards', () => {
    const s = prepared();
    expect(launch(s, MILL).status).toBe('accepted');
    expect(s.state.combat).toMatchObject({ id: FIGHT, encounter: MILL, round: 0 });
    expect(launch(s, CHAPEL, 'cmb_fight002').reasons).toEqual([{ code: 'combatOn' }]);
    s.dm('endCombat', { combat: FIGHT });
    expect(launch(s, CHAPEL, 'cmb_fight002').status).toBe('accepted');
    expect(encountersOf(s.state)).toHaveLength(2);
  });

  it('are concluded by the end of their fight, stay so when changed, and can be fought again or removed', () => {
    const s = prepared();
    const mill = () => encountersOf(s.state).find((e) => e.id === MILL);
    launch(s, MILL);
    expect(mill()).not.toHaveProperty('concluded');
    const ended = s.dm('endCombat', { combat: FIGHT });
    expect(mill()?.concluded).toBe(true);
    expect(encountersOf(s.state).find((e) => e.id === CHAPEL)).not.toHaveProperty('concluded');
    expect(s.dm('undo', { command: keyOf(ended) }).status).toBe('accepted');
    expect(s.state.combat?.id).toBe(FIGHT);
    expect(mill()).not.toHaveProperty('concluded');

    s.dm('endCombat', { combat: FIGHT });
    s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters: [] });
    expect(mill()).toEqual({ id: MILL, name: 'Mill', monsters: [], characters: [], concluded: true });
    expect(launch(s, MILL, 'cmb_fight002').status).toBe('accepted');
    expect(s.dm('endCombat', { combat: 'cmb_fight002' }).status).toBe('accepted');
    expect(s.dm('removeEncounter', { encounter: MILL }).status).toBe('accepted');
    expect(mill()).toBeUndefined();
  });

  it('a fight ends as well when its encounter was removed meanwhile', () => {
    const s = prepared();
    launch(s, MILL);
    s.dm('removeEncounter', { encounter: MILL });
    expect(s.dm('endCombat', { combat: FIGHT }).status).toBe('accepted');
    expect(s.state.combat).toBeNull();
    expect(encountersOf(s.state).map((e) => e.id)).toEqual([CHAPEL]);
  });

  it('a fight names only an encounter that exists, and may name none', () => {
    const s = prepared();
    expect(launch(s, 'enc_nowhere1').reasons).toEqual([{ code: 'noEncounter' }]);
    s.dm('startCombat', { combat: FIGHT, combatants: [] });
    expect(s.state.combat).not.toHaveProperty('encounter');
  });

  it('are the DM’s alone: a player neither sees nor prepares them', () => {
    const s = prepared();
    launch(s, MILL);
    const seen = JSON.stringify(aliceView(s));
    expect(seen).toContain('Goblin 1');
    expect(seen).not.toContain('SECRET');
    expect(seen).not.toContain(MILL);
    expect(s.send(alice, 'prepareEncounter', { encounter: 'enc_alice001', name: 'Mine', monsters: [] }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'removeEncounter', { encounter: MILL }).reasons).toEqual([{ code: 'permission' }]);
  });

  it('keep the pack of their monsters from being removed', () => {
    expect(packUses(prepared().state, 'srd52').filter((u) => u.kind === 'encounter')).toEqual([{ kind: 'encounter', name: 'SECRET mill', ids: [GOBLIN] }]);
  });
});
