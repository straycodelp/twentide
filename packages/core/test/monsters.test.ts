// A monster in a fight: armor class and hit points, damage and healing of several at once, conditions, bands.
import { describe, expect, it } from 'vitest';
import { concentrationDue, history, monsterInitiative, monsterNumbers, type Combatant, type Fact, type Viewer } from '../src/index.ts';
import { ALICE, alice, aliceView, BOB, handlers, HERO, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const FIGHT = 'cmb_fight001';
const VEX = 'cbt_vex00001';
const GOB1 = 'cbt_goblin01';
const GOB2 = 'cbt_goblin02';
const SHADE = 'cbt_shade001';
const GOBLIN = 'srd52:monster/goblin-warrior';
const PRONE = 'srd52:condition/prone';

const keyOf = (f: Fact): string => (f.command ? `${f.command.id.dev}/${f.command.id.nonce}` : '');
const goblin = (id: string, n: number) => ({ kind: 'monster', id, name: `Goblin ${n}`, monster: GOBLIN, ac: 15, maxHp: 10 });

/** Vex (Alice) and Sef (Bob) in a fight, with two goblins of 10 hit points and a hidden shade of unknown ones. */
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
  expect(s.dm('startCombat', { combat: FIGHT, combatants: [{ kind: 'character', id: VEX, character: HERO }] }).status).toBe('accepted');
  expect(s.dm('addCombatant', { combat: FIGHT, combatants: [goblin(GOB1, 1), goblin(GOB2, 2)], initiative: 12 }).status).toBe('accepted');
  const shade = { kind: 'monster', id: SHADE, name: 'Shade', monster: null, reveal: 'hidden' };
  expect(s.dm('addCombatant', { combat: FIGHT, combatants: [shade], initiative: 5 }).status).toBe('accepted');
  return s;
}

const monster = (s: Session, id: string): Extract<Combatant, { kind: 'monster' }> => {
  const c = s.state.combat?.combatants[id];
  if (c?.kind !== 'monster') throw new Error(`no monster ${id}`);
  return c;
};
const hp = (s: Session, id: string) => s.state.characters[id]?.hp.damage;
const damage = (s: Session, targets: unknown[], by = s.dm.bind(s)) => by('damageTargets', { combat: FIGHT, targets });
const heal = (s: Session, targets: unknown[]) => s.dm('healTargets', { combat: FIGHT, targets });
const on = (id: string, amount: number) => ({ target: { combatant: id }, amount });
const onCharacter = (id: string, amount: number) => ({ target: { character: id }, amount });

describe('monsters enter the fight', () => {
  it('as several copies in one fact, each with its numbers, and one undo takes them all back', () => {
    const s = fight();
    expect(monster(s, GOB1)).toMatchObject({ name: 'Goblin 1', ac: 15, maxHp: 10, damage: 0, reveal: 'name', initiative: 12 });
    expect(s.state.combat?.order).toEqual([GOB1, GOB2, SHADE, VEX]);
    const added = s.dm('addCombatant', { combat: FIGHT, combatants: [goblin('cbt_goblin03', 3), goblin('cbt_goblin04', 4)], initiative: null });
    expect(s.state.combat?.order).toEqual([GOB1, GOB2, SHADE, VEX, 'cbt_goblin03', 'cbt_goblin04']);
    expect(s.dm('undo', { command: keyOf(added) }).status).toBe('accepted');
    expect(Object.keys(s.state.combat?.combatants ?? {})).toHaveLength(4);
  });

  it('without numbers, not known; a character alone; the first builds’ form still works', () => {
    const s = fight();
    expect(monster(s, SHADE)).toMatchObject({ ac: null, maxHp: null, reveal: 'hidden' });
    const twice = s.dm('addCombatant', { combat: FIGHT, combatants: [goblin('cbt_goblin05', 5), goblin('cbt_goblin05', 6)], initiative: 1 });
    expect(twice.reasons).toEqual([{ code: 'invalidArgs' }]);
    const mixed = [{ kind: 'character', id: 'cbt_sef00001', character: CLERIC }, goblin('cbt_goblin05', 5)];
    expect(s.dm('addCombatant', { combat: FIGHT, combatants: mixed, initiative: 1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('addCombatant', { combat: FIGHT, combatant: { kind: 'character', id: 'cbt_sef00001', character: CLERIC }, initiative: 1 }).status).toBe('accepted');
    const many = Array.from({ length: 21 }, (_, i) => goblin(`cbt_horde${String(i).padStart(3, '0')}`, i));
    expect(s.dm('addCombatant', { combat: FIGHT, combatants: many, initiative: 1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('take the campaign’s reveal when the command names none', () => {
    const s = fight();
    expect(s.dm('setSetting', { key: 'monsterReveal', value: 'band' }).status).toBe('accepted');
    s.dm('addCombatant', { combat: FIGHT, combatants: [{ kind: 'monster', id: 'cbt_wolf0001', name: 'Wolf', monster: null }], initiative: 3 });
    expect(monster(s, 'cbt_wolf0001').reveal).toBe('band');
    expect(aliceView(s).campaign.settings).not.toHaveProperty('monsterReveal');
    s.dm('setSetting', { key: 'monsterReveal', value: 'name' });
    expect(s.state.campaign.settings).not.toHaveProperty('monsterReveal');
    expect(s.dm('setSetting', { key: 'monsterReveal', value: 'name' }).effects).toEqual([]);
  });
});

describe('setMonster', () => {
  it('corrects name, armor class and hit points; a lower maximum cuts the damage in the same fact', () => {
    const s = fight();
    damage(s, [on(GOB1, 8)]);
    const set = s.dm('setMonster', { combat: FIGHT, combatant: GOB1, name: 'Boss', ac: 17, maxHp: 5 });
    expect(monster(s, GOB1)).toMatchObject({ name: 'Boss', ac: 17, maxHp: 5, damage: 5 });
    expect(s.dm('undo', { command: keyOf(set) }).status).toBe('accepted');
    expect(monster(s, GOB1)).toMatchObject({ name: 'Goblin 1', ac: 15, maxHp: 10, damage: 8 });
    expect(s.dm('setMonster', { combat: FIGHT, combatant: GOB1, maxHp: null }).status).toBe('accepted');
    expect(monster(s, GOB1)).toMatchObject({ maxHp: null, damage: 8 });
  });

  it('is the DM’s, and refuses a character or nothing to set', () => {
    const s = fight();
    expect(s.send(alice, 'setMonster', { combat: FIGHT, combatant: GOB1, ac: 1 }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.dm('setMonster', { combat: FIGHT, combatant: VEX, ac: 1 }).reasons).toEqual([{ code: 'noCombatant' }]);
    expect(s.dm('setMonster', { combat: FIGHT, combatant: GOB1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });
});

describe('damage and healing of several targets', () => {
  it('an area: each target its own amount, one fact, one undo', () => {
    const s = fight();
    const before = hp(s, HERO) ?? 0;
    const hit = damage(s, [on(GOB1, 7), on(GOB2, 3), onCharacter(HERO, 4)]);
    expect(hit.status).toBe('accepted');
    expect([monster(s, GOB1).damage, monster(s, GOB2).damage, hp(s, HERO)]).toEqual([7, 3, before + 4]);
    expect(s.dm('undo', { command: keyOf(hit) }).status).toBe('accepted');
    expect([monster(s, GOB1).damage, monster(s, GOB2).damage, hp(s, HERO)]).toEqual([0, 0, before]);
  });

  it('a monster’s damage stays between 0 and its maximum, uncapped while that is not known', () => {
    const s = fight();
    damage(s, [on(GOB1, 25), on(SHADE, 40)]);
    expect([monster(s, GOB1).damage, monster(s, SHADE).damage]).toEqual([10, 40]);
    // Down, it stays in the order; healing brings it back, as a monster has no death saves.
    expect(s.state.combat?.order).toContain(GOB1);
    heal(s, [on(GOB1, 3), on(SHADE, 100)]);
    expect([monster(s, GOB1).damage, monster(s, SHADE).damage]).toEqual([7, 0]);
  });

  it('an undo stays within the maximum the monster has now', () => {
    const s = fight();
    damage(s, [on(GOB1, 6)]);
    const healed = heal(s, [on(GOB1, 6)]);
    s.dm('setMonster', { combat: FIGHT, combatant: GOB1, maxHp: 4 });
    const undone = s.dm('undo', { command: keyOf(healed) });
    expect(undone.reasons).toEqual([{ code: 'capped' }]);
    expect(monster(s, GOB1).damage).toBe(4);
  });

  it('an undo skips the targets that are gone, and says so', () => {
    const s = fight();
    const hit = damage(s, [on(GOB1, 5), on(GOB2, 5)]);
    s.dm('removeCombatant', { combat: FIGHT, combatant: GOB2 });
    const undone = s.dm('undo', { command: keyOf(hit) });
    expect(undone).toMatchObject({ status: 'accepted', reasons: [{ code: 'skipped' }] });
    expect(monster(s, GOB1).damage).toBe(0);

    const again = damage(s, [on(GOB1, 5)]);
    s.dm('endCombat', { combat: FIGHT });
    expect(s.dm('undo', { command: keyOf(again) }).reasons).toEqual([{ code: 'superseded' }]);
  });

  it('a target that would be refused refuses the whole command, naming it', () => {
    const s = fight();
    expect(damage(s, [on(GOB1, 3), on('cbt_nobody01', 3)]).reasons).toEqual([{ code: 'noCombatant', params: { combatant: 'cbt_nobody01' } }]);
    expect(damage(s, [on(GOB1, 3), on(VEX, 3)]).reasons).toEqual([{ code: 'noCombatant', params: { combatant: VEX } }]);
    expect(damage(s, [onCharacter('chr_nobody01', 3)]).reasons).toEqual([{ code: 'noCharacter', params: { character: 'chr_nobody01' } }]);
    expect(monster(s, GOB1).damage).toBe(0);
    expect(s.dm('correct', { character: CLERIC, field: 'deathSaves', which: 'failures', from: 0, to: 3 }).status).toBe('accepted');
    expect(heal(s, [onCharacter(HERO, 1), onCharacter(CLERIC, 5)]).reasons).toEqual([{ code: 'dead', params: { character: CLERIC } }]);
  });

  it('refuses a target named twice, a monster without its fight, and a fight that is over', () => {
    const s = fight();
    expect(damage(s, [on(GOB1, 3), on(GOB1, 3)]).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('damageTargets', { targets: [on(GOB1, 3)] }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('damageTargets', { combat: 'cmb_other001', targets: [on(GOB1, 3)] }).reasons).toEqual([{ code: 'staleCombat' }]);
    expect(s.dm('damageTargets', { targets: [] }).reasons).toEqual([{ code: 'invalidArgs' }]);
    // Characters alone need no fight.
    expect(s.dm('damageTargets', { targets: [onCharacter(HERO, 1)] }).status).toBe('accepted');
  });

  it('a character dropped to 0 loses concentration in the same fact', () => {
    const s = fight();
    s.send(alice, 'startConcentration', { character: HERO, spell: 'srd52:spell/hex', id: 'con_vex00001' });
    const area = [on(GOB1, 1), onCharacter(HERO, 44), onCharacter(CLERIC, 3)];
    expect(concentrationDue(s.state, area)).toEqual([{ character: HERO, dc: 22 }]);
    expect(concentrationDue(s.state, [onCharacter(HERO, 0)])).toEqual([]);
    damage(s, [on(GOB1, 1), onCharacter(HERO, 1)]);
    expect(s.state.characters[HERO]?.concentration).not.toBeNull();
    damage(s, [onCharacter(HERO, 500)]);
    expect(s.state.characters[HERO]?.concentration).toBeNull();
  });

  it('each target is checked by the matrix: a player heals allies by request, and never touches a monster', () => {
    const s = fight();
    damage(s, [onCharacter(HERO, 4), onCharacter(CLERIC, 4)]);
    expect(s.send(alice, 'healTargets', { targets: [onCharacter(HERO, 2)] }).status).toBe('accepted');
    expect(s.send(alice, 'healTargets', { targets: [onCharacter(HERO, 1), onCharacter(CLERIC, 2)] }).status).toBe('pending');
    expect(damage(s, [on(GOB1, 3)], (type, args) => s.send(alice, type, args)).reasons).toEqual([{ code: 'permission' }]);
    expect(damage(s, [onCharacter(HERO, 1), on(GOB1, 3)], (type, args) => s.send(alice, type, args)).reasons).toEqual([{ code: 'permission' }]);
  });
});

describe('conditions on a monster', () => {
  it('are put and taken away by the DM, and a player sees them as ids from name up', () => {
    const s = fight();
    const put = s.dm('addCondition', { combat: FIGHT, combatant: GOB1, condition: PRONE });
    expect(monster(s, GOB1).conditions).toEqual({ [PRONE]: {} });
    expect(s.dm('addCondition', { combat: FIGHT, combatant: GOB1, condition: PRONE }).effects).toEqual([]);
    s.dm('addCondition', { combat: FIGHT, combatant: SHADE, condition: PRONE });
    const seen = aliceView(s).combat?.combatants ?? {};
    expect(seen[GOB1]).toMatchObject({ conditions: [PRONE], down: false });
    expect(seen).not.toHaveProperty(SHADE);
    s.dm('removeCondition', { combat: FIGHT, combatant: GOB1, condition: PRONE });
    expect(monster(s, GOB1).conditions).toEqual({});
    expect(keyOf(put)).not.toBe('');
  });

  it('refuse a player, exhaustion, and a combatant that is not a monster', () => {
    const s = fight();
    expect(s.send(alice, 'addCondition', { combat: FIGHT, combatant: GOB1, condition: PRONE }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.dm('addCondition', { combat: FIGHT, combatant: GOB1, condition: 'srd52:condition/exhaustion' }).reasons).toEqual([{ code: 'exhaustionLevels' }]);
    expect(s.dm('addCondition', { combat: FIGHT, combatant: VEX, condition: PRONE }).reasons).toEqual([{ code: 'noCombatant' }]);
    expect(s.dm('removeCondition', { combat: 'cmb_other001', combatant: GOB1, condition: PRONE }).reasons).toEqual([{ code: 'staleCombat' }]);
  });
});

describe('what players see of a monster', () => {
  it('a band once revealed, down from name up', () => {
    const s = fight();
    damage(s, [on(GOB1, 10), on(GOB2, 4)]);
    expect(aliceView(s).combat?.combatants[GOB1]).toEqual({ kind: 'monster', name: 'Goblin 1', initiative: 12, down: true, conditions: [] });
    s.dm('revealMonster', { combat: FIGHT, combatant: GOB2, reveal: 'band' });
    expect(aliceView(s).combat?.combatants[GOB2]).toMatchObject({ band: 'hurt', down: false });
  });

  it('in the history: what was done to the monsters they see, with the amounts; a hidden one left out', () => {
    const s = fight();
    const viewer: Viewer = { person: BOB, isDm: false, session: 'open' };
    const seen = () => history(s.state, s.facts, viewer, { categoryOf: (type) => handlers[type]?.category });
    damage(s, [on(GOB1, 4), on(SHADE, 9)]);
    expect(seen().at(-1)).toMatchObject({ type: 'damageTargets', summary: { combatant: GOB1 }, targets: [{ target: { combatant: GOB1 }, amount: 4 }] });
    const shown = seen().length;
    damage(s, [on(SHADE, 2)]);
    expect(seen()).toHaveLength(shown);
    damage(s, [on(GOB2, 3), onCharacter(HERO, 2)]);
    expect(seen().at(-1)).toMatchObject({ summary: { character: HERO, combatant: GOB2 }, targets: [{ amount: 3 }, { amount: 2 }] });
    // The DM's corrections of a monster are not events of the group.
    const before = seen().length;
    s.dm('setMonster', { combat: FIGHT, combatant: GOB1, maxHp: 2 });
    s.dm('revealMonster', { combat: FIGHT, combatant: GOB2, reveal: 'band' });
    expect(seen()).toHaveLength(before);
    s.dm('addCondition', { combat: FIGHT, combatant: GOB2, condition: PRONE });
    expect(seen().at(-1)).toMatchObject({ type: 'addCondition', summary: { combatant: GOB2 } });
    // The author reads all of it.
    const all = history(s.state, s.facts, { person: ALICE, isDm: true, session: 'open' }, { categoryOf: (type) => handlers[type]?.category });
    expect(all.filter((e) => e.type === 'damageTargets')[0]?.targets).toHaveLength(2);
  });

  it("the DM still reads a monster's name in the history once the fight is over", () => {
    const s = fight();
    damage(s, [on(GOB1, 4), onCharacter(HERO, 2)]);
    expect(s.dm('endCombat', { combat: FIGHT }).status).toBe('accepted');
    const dm = history(s.state, s.facts, { person: ALICE, isDm: true, session: 'open' }, { categoryOf: (type) => handlers[type]?.category });
    expect(dm.find((e) => e.type === 'damageTargets')?.targets).toEqual([
      { target: { combatant: GOB1 }, amount: 4, name: 'Goblin 1' },
      { target: { character: HERO }, amount: 2 },
    ]);
  });
});

describe('gainLevels', () => {
  it('a level for each character in one fact, and one undo', () => {
    const s = fight();
    const levels = s.dm('gainLevels', { levels: [{ character: HERO, class: 'srd52:class/warlock' }, { character: CLERIC, class: 'srd52:class/cleric', hp: 6 }] });
    expect(levels.status).toBe('accepted');
    expect(s.state.characters[HERO]?.classes[0]).toMatchObject({ levels: 2, hpRolls: [8, 5] });
    expect(s.state.characters[CLERIC]?.classes[0]).toMatchObject({ levels: 2, hpRolls: [8, 6] });
    expect(s.dm('undo', { command: keyOf(levels) }).status).toBe('accepted');
    expect(s.state.characters[CLERIC]?.classes[0]?.levels).toBe(1);
  });

  it('writes only the class it changes: a subclass picked afterwards leaves the party’s level undoable', () => {
    const s = fight();
    const both = () => [{ character: HERO, class: 'srd52:class/warlock' }, { character: CLERIC, class: 'srd52:class/cleric' }];
    s.dm('gainLevels', { levels: both() });
    const third = s.dm('gainLevels', { levels: both() });
    expect(third.effects.map((e) => e.path.slice(2).join('.'))).toEqual([1, 2].flatMap(() => ['classes.0.levels', 'classes.0.hpRolls', 'experience', 'experienceLent.3']));
    expect(s.dm('chooseSubclass', { character: HERO, class: 'srd52:class/warlock', subclass: 'srd52:subclass/fiend-patron' }).status).toBe('accepted');
    expect(s.dm('undo', { command: keyOf(third) }).status).toBe('accepted');
    expect(s.state.characters[HERO]?.classes[0]).toMatchObject({ levels: 2, subclass: 'srd52:subclass/fiend-patron' });
    // A new class still adds its entry to the list.
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/fighter' });
    expect(s.state.characters[HERO]?.classes.map((c) => [c.class, c.levels])).toEqual([['srd52:class/warlock', 2], ['srd52:class/fighter', 1]]);
  });

  it('an entry that would be refused refuses all, naming the character', () => {
    const s = fight();
    const bad = s.dm('gainLevels', { levels: [{ character: HERO, class: 'srd52:class/warlock' }, { character: CLERIC, class: 'srd52:class/cleric', hp: 99 }] });
    expect(bad.reasons).toEqual([{ code: 'invalidHp', params: { character: CLERIC } }]);
    expect(s.state.characters[HERO]?.classes[0]?.levels).toBe(1);
    expect(s.dm('gainLevels', { levels: [{ character: HERO, class: 'srd52:class/warlock' }, { character: HERO, class: 'srd52:class/warlock' }] }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.send(alice, 'gainLevels', { levels: [{ character: HERO, class: 'srd52:class/warlock' }] }).status).toBe('pending');
  });
});

describe('the numbers a pack gives a monster', () => {
  it('are read from both shapes: the first armor class, the average hit points', () => {
    expect(monsterNumbers({ armorClass: [{ value: 15 }, { value: 17, armor: ['srd52:item/shield'] }], hitPoints: 11 })).toEqual({ ac: 15, maxHp: 11 });
    expect(monsterNumbers({ ac: 16, hp: 66, hpDice: '12d8 + 12' })).toEqual({ ac: 16, maxHp: 66 });
    expect(monsterNumbers({ armorClass: [], hp: 'many' })).toEqual({ ac: null, maxHp: null });
    expect(monsterNumbers(null)).toEqual({ ac: null, maxHp: null });
  });

  it('include the bonus to initiative: the one written, or of its Dexterity', () => {
    expect(monsterInitiative({ initiative: { bonus: 7, score: 17 }, abilities: { dex: 14 } })).toBe(7);
    expect(monsterInitiative({ abilities: { dex: 7 } })).toBe(-2);
    expect(monsterInitiative({})).toBeNull();
    expect(monsterInitiative(null)).toBeNull();
  });
});
