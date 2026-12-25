// The experience a fight gives as it ends, and the monsters that left its order before.
import { describe, expect, it } from 'vitest';
import { commandKey, history, MAX_EXPERIENCE, removedMonsters, type Fact, type HistoryEntry } from '../src/index.ts';
import { ALICE, alice, BOB, create, handlers, HERO, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const FIGHT = 'cmb_fight001';
const GOBLIN = 'srd52:monster/goblin-warrior';
const [VEX, SEF, ONE, TWO, CHIEF] = ['cbt_vex00001', 'cbt_sef00001', 'cbt_goblin01', 'cbt_goblin02', 'cbt_chief001'];

const monster = (id: string, name: string, maxHp: number | null = 10) => ({ kind: 'monster', id, name, monster: GOBLIN, ac: 15, maxHp });
const to = (character: string, amount: number) => ({ target: { character }, amount });
const undo = (s: Session, f: Fact): Fact => s.dm('undo', { command: f.command ? commandKey(f.command) : '' });
const xp = (s: Session): (number | undefined)[] => [HERO, CLERIC].map((id) => s.state.characters[id]?.experience);

function fight(): Session {
  const s = withHero();
  s.dm('createCharacter', create({ id: CLERIC, name: 'Sef', class: 'srd52:class/cleric' }));
  s.dm('assignCharacter', { character: CLERIC, person: BOB });
  const combatants = [{ kind: 'character', id: VEX, character: HERO }, { kind: 'character', id: SEF, character: CLERIC }, monster(ONE, 'Goblin 1'), monster(TWO, 'Goblin 2'), monster(CHIEF, 'Chief', null)];
  expect(s.dm('startCombat', { combat: FIGHT, combatants }).status).toBe('accepted');
  return s;
}
const end = (s: Session, ...experience: ReturnType<typeof to>[]): Fact => s.dm('endCombat', { combat: FIGHT, experience });
const remove = (s: Session, combatant: string): Fact => s.dm('removeCombatant', { combat: FIGHT, combatant });
const removed = (s: Session) => removedMonsters(s.facts, FIGHT);

describe('ending a fight with its experience', () => {
  it('is one fact, and one undo brings the fight back and takes the points, so ending again gives them once', () => {
    const s = fight();
    const ended = end(s, to(HERO, 75), to(CLERIC, 75));
    expect([ended.status, s.state.combat, ...xp(s)]).toEqual(['accepted', null, 75, 75]);
    expect(undo(s, ended).status).toBe('accepted');
    expect([s.state.combat?.id, ...xp(s)]).toEqual([FIGHT, 0, 0]);
    end(s, to(HERO, 75), to(CLERIC, 75));
    expect(xp(s)).toEqual([75, 75]);
  });

  it('an undo leaves the points awarded since, and stops at the total of a level gained since', () => {
    const s = fight();
    const ended = end(s, to(HERO, 300), to(CLERIC, 100));
    s.dm('gainExperience', { targets: [to(CLERIC, 40)] });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    expect(undo(s, ended).reasons).toEqual([{ code: 'capped' }]);
    expect(xp(s)).toEqual([300, 40]);
  });

  it('refuses the whole ending for an unknown character, one named twice or an amount that makes no sense', () => {
    const s = fight();
    expect(end(s, to('chr_nobody01', 5)).reasons).toEqual([{ code: 'noCharacter', params: { character: 'chr_nobody01' } }]);
    for (const wrong of [[to(HERO, 0)], [to(HERO, MAX_EXPERIENCE + 1)], [to(HERO, 5), to(HERO, 5)]]) expect(end(s, ...wrong).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.state.combat?.id).toBe(FIGHT);
  });

  it("is the DM's: a player who may end a fight gives no points with it", () => {
    const s = fight();
    expect(s.dm('setPermissions', { category: 'combat', scope: 'table', value: 'yes' }).status).toBe('accepted');
    expect(s.send(alice, 'endCombat', { combat: FIGHT, experience: [to(HERO, 500)] })).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
    expect(s.send(alice, 'endCombat', { combat: FIGHT }).status).toBe('accepted');
  });

  it("shows a player their own points alone, and the DM everyone's", () => {
    const s = fight();
    end(s, to(HERO, 75), to(CLERIC, 60));
    const last = (person: string, isDm: boolean): HistoryEntry | undefined =>
      history(s.state, s.facts, { person, isDm, session: 'open' }, { categoryOf: (type) => handlers[type]?.category }).at(-1);
    expect(last(ALICE, false)).toMatchObject({ type: 'endCombat', summary: { character: HERO }, targets: [to(HERO, 75)] });
    expect(last(ALICE, false)?.targets).toHaveLength(1);
    expect(last('', true)?.targets).toEqual([to(HERO, 75), to(CLERIC, 60)]);
  });
});

describe('the monsters taken out of the order', () => {
  it('are remembered with what they were, and whether they were down: null when nobody knows', async () => {
    const s = fight();
    expect(s.dm('damageTargets', { combat: FIGHT, targets: [{ target: { combatant: ONE }, amount: 12 }] }).status).toBe('accepted');
    for (const id of [ONE, TWO, CHIEF, SEF]) remove(s, id);
    expect(await removed(s)).toEqual([
      { id: ONE, name: 'Goblin 1', monster: GOBLIN, down: true },
      { id: TWO, name: 'Goblin 2', monster: GOBLIN, down: false },
      { id: CHIEF, name: 'Chief', monster: GOBLIN, down: null },
    ]);
  });

  it('are not those back in the order, nor one whose arrival was undone', async () => {
    const s = fight();
    undo(s, remove(s, ONE));
    undo(s, s.dm('addCombatant', { combat: FIGHT, combatants: [monster('cbt_late0001', 'Late')], initiative: null }));
    expect(await removed(s)).toEqual([]);
  });

  it('are still known after the end is undone, and never those of another fight', async () => {
    const s = fight();
    remove(s, ONE);
    undo(s, end(s));
    remove(s, TWO);
    expect((await removed(s)).map((m) => m.id)).toEqual([ONE, TWO]);
    s.dm('endCombat', { combat: FIGHT });
    s.dm('startCombat', { combat: 'cmb_fight002', combatants: [monster('cbt_other001', 'Other')] });
    s.dm('removeCombatant', { combat: 'cmb_fight002', combatant: 'cbt_other001' });
    expect((await removed(s)).map((m) => m.id)).toEqual([ONE, TWO]);
    expect((await removedMonsters(s.facts, 'cmb_fight002')).map((m) => m.id)).toEqual(['cbt_other001']);
  });
});
