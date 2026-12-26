// The round and the turn an entry of the history happened in.
import { describe, expect, it } from 'vitest';
import { commandKey, history, recentHistory, type Command, type Fact, type HistoryEntry, type Viewer } from '../src/index.ts';
import { ALICE, alice, handlers, HERO, withHero, type Session } from './session.ts';

const FIGHT = 'cmb_fight001';
const VEX = 'cbt_vex00001';
const GOBLIN = 'cbt_goblin01';
const options = { categoryOf: (type: string) => handlers[type]?.category };
const DM: Viewer = { person: '', isDm: true, session: 'open' };
const PLAYER: Viewer = { person: ALICE, isDm: false, session: 'open' };

/** Vex and a goblin, with the order made and no turn begun. */
function fight(reveal: 'name' | 'hidden' = 'name'): Session {
  const s = withHero();
  s.dm('startCombat', { combat: FIGHT, combatants: [{ kind: 'character', id: VEX, character: HERO }, { kind: 'monster', id: GOBLIN, name: 'Goblin', monster: null, reveal }] });
  s.dm('setInitiative', { combat: FIGHT, combatant: VEX, value: 15 });
  s.dm('setInitiative', { combat: FIGHT, combatant: GOBLIN, value: 12 });
  return s;
}
const next = (s: Session, from: string | null): Fact => s.dm('nextTurn', { combat: FIGHT, from });
const hit = (s: Session): Fact => s.dm('applyDamage', { character: HERO, amount: 1 });
const turnOf = (s: Session, fact: Fact, viewer = DM, facts: readonly Fact[] = s.facts): HistoryEntry['turn'] =>
  history(s.state, facts, viewer, options).find((e) => e.at.seq === fact.seq)?.turn;
const vex = (s: Session) => ({ character: HERO, name: s.state.characters[HERO]?.name });

describe('the turn of an entry', () => {
  it('is the one going on when it happened, and none outside a fight', () => {
    const s = fight();
    const before = hit(s);
    next(s, null);
    const first = hit(s);
    next(s, VEX);
    const second = hit(s);
    const passed = next(s, GOBLIN);
    const third = hit(s);
    const end = s.dm('endCombat', { combat: FIGHT });
    const after = hit(s);
    expect(turnOf(s, before)).toEqual({ fight: FIGHT, round: 0 });
    expect(turnOf(s, first)).toEqual({ fight: FIGHT, round: 1, of: vex(s) });
    expect(turnOf(s, second)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
    // What closes a turn belongs to it.
    expect(turnOf(s, passed)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
    expect(turnOf(s, third)).toEqual({ fight: FIGHT, round: 2, of: vex(s) });
    expect(turnOf(s, end)).toEqual({ fight: FIGHT, round: 2, of: vex(s) });
    expect(turnOf(s, after)).toBeUndefined();
    expect(turnOf(s, s.facts[0] as Fact)).toBeUndefined();
  });

  it('is the same when the facts before it are no longer kept', () => {
    const s = fight();
    next(s, null);
    const kept = [hit(s), next(s, VEX), hit(s), next(s, GOBLIN), hit(s)];
    const expected = kept.map((f) => turnOf(s, f));
    for (let from = 0; from < kept.length; from++) expect(kept.slice(from).map((f) => turnOf(s, f, DM, kept.slice(from)))).toEqual(expected.slice(from));
    const whole = expected[0];
    s.dm('endCombat', { combat: FIGHT });
    const rest = s.facts.slice(s.facts.indexOf(kept[0] as Fact));
    expect(turnOf(s, kept[0] as Fact, DM, rest)).toEqual(whole);
  });

  it('goes back when the passing of a turn is undone', () => {
    const s = fight();
    next(s, null);
    const passed = next(s, VEX);
    expect(s.dm('undo', { command: commandKey(passed.command as Command) }).status).toBe('accepted');
    expect(turnOf(s, hit(s))).toEqual({ fight: FIGHT, round: 1, of: vex(s) });
  });

  it('keeps the name of a monster that left the fight', () => {
    const s = fight();
    next(s, null);
    next(s, VEX);
    const during = hit(s);
    s.dm('removeCombatant', { combat: FIGHT, combatant: GOBLIN });
    s.dm('endCombat', { combat: FIGHT });
    expect(turnOf(s, during)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
  });
});

describe('the turn a player reads', () => {
  it('is told on what they see, though not that the DM passed it', () => {
    const s = fight();
    next(s, null);
    const passed = next(s, VEX);
    const during = hit(s);
    expect(turnOf(s, during, PLAYER)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
    expect(history(s.state, s.facts, PLAYER, options).some((e) => e.at.seq === passed.seq)).toBe(false);
    expect(Object.values(recentHistory(s.state, s.facts, PLAYER, options)).at(-1)?.turn).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
  });

  it('never names a hidden monster, during the fight or after', () => {
    const s = fight('hidden');
    next(s, null);
    next(s, VEX);
    const during = hit(s);
    expect(turnOf(s, during, PLAYER)).toEqual({ fight: FIGHT, round: 1 });
    expect(turnOf(s, during)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
    s.dm('endCombat', { combat: FIGHT });
    expect(turnOf(s, during, PLAYER)).toEqual({ fight: FIGHT, round: 1 });
  });

  it('names it once it is revealed', () => {
    const s = fight('hidden');
    next(s, null);
    next(s, VEX);
    const during = s.send(alice, 'applyDamage', { character: HERO, amount: 1 });
    s.dm('revealMonster', { combat: FIGHT, combatant: GOBLIN, reveal: 'name' });
    expect(turnOf(s, during, PLAYER)).toEqual({ fight: FIGHT, round: 1, of: { name: 'Goblin' } });
  });
});
