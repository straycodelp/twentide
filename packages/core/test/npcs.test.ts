// Characters nobody plays, marked as such: in a fight they are seen as monsters are, and encounters hold them.
import { describe, expect, it } from 'vitest';
import { commandKey, encountersOf, history, view, type Combatant, type Command, type Fact, type PlayerView, type ViewContext } from '../src/index.ts';
import { ALICE, alice, create, handlers, HERO, withHero, type Session } from './session.ts';

const NPC = 'chr_npc00001';
const FIGHT = 'cmb_fight001';
const VEX = 'cbt_vex00001';
const RIVAL = 'cbt_rival001';
const MILL = 'enc_mill0001';
const PRONE = 'srd52:condition/prone';
const BLESS = 'srd52:spell/bless';
const viewer = { person: ALICE, isDm: false, session: 'open' } as const;

const keyOf = (f: Fact): string => commandKey(f.command as Command);
const ok = (f: Fact): Fact => {
  expect(f.reasons ?? []).toEqual([]);
  expect(f.status).toBe('accepted');
  return f;
};

/** Vex, played by Alice, and Mara, a character of the DM marked as nobody's. */
function withNpc(): Session {
  const s = withHero();
  ok(s.dm('createCharacter', create({ id: NPC, name: 'SECRET Mara', npc: true })));
  return s;
}

const fighter = (reveal?: string) => ({ kind: 'character', id: RIVAL, character: NPC, ...(reveal && { reveal }) });

function fight(reveal?: string): Session {
  const s = withNpc();
  ok(s.dm('startCombat', { combat: FIGHT, combatants: [{ kind: 'character', id: VEX, character: HERO }, fighter(reveal)] }));
  return s;
}

const revealOf = (s: Session, id = RIVAL): string | undefined => (s.state.combat?.combatants[id] as Combatant | undefined)?.reveal;
const seenBy = (s: Session, derived: ViewContext['derived']): PlayerView => view(s.state, viewer, { at: null, time: 0, derived, playerPacks: new Set(['srd52']) }) as PlayerView;
const seen = (s: Session): PlayerView => seenBy(s, { [HERO]: s.sheet(HERO), [NPC]: s.sheet(NPC) });
const read = (s: Session) => history(s.state, s.facts, viewer, { categoryOf: (type) => handlers[type]?.category });

describe('the mark of a character nobody plays', () => {
  it('is set as the character is made or later, and taken back', () => {
    const s = withNpc();
    expect(s.state.characters[NPC]).toMatchObject({ npc: true, owner: null });
    expect(s.state.characters[HERO]?.npc).toBe(false);
    const off = ok(s.dm('setNpc', { character: NPC, npc: false }));
    expect(s.state.characters[NPC]?.npc).toBe(false);
    ok(s.dm('undo', { command: keyOf(off) }));
    expect(s.state.characters[NPC]?.npc).toBe(true);
    expect(s.dm('setNpc', { character: NPC, npc: true }).effects).toEqual([]);
  });

  it('is not for a character somebody plays, and only the DM sets it', () => {
    const s = withNpc();
    expect(s.dm('setNpc', { character: HERO, npc: true }).reasons).toEqual([{ code: 'played' }]);
    expect(s.dm('setNpc', { character: 'chr_nobody01', npc: true }).reasons).toEqual([{ code: 'noCharacter' }]);
    expect(s.send(alice, 'setNpc', { character: HERO, npc: true }).status).not.toBe('accepted');
    ok(s.dm('setPermissions', { category: 'build', scope: 'mine', value: 'yes' }));
    expect(s.send(alice, 'createCharacter', create({ id: 'chr_alice001', npc: true })).reasons).toEqual([{ code: 'permission' }]);
  });

  it('goes when the character is given to a player, in one fact, and one undo brings both back', () => {
    const s = withNpc();
    const given = ok(s.dm('assignCharacter', { character: NPC, person: ALICE }));
    expect(s.state.characters[NPC]).toMatchObject({ npc: false, owner: ALICE });
    ok(s.dm('undo', { command: keyOf(given) }));
    expect(s.state.characters[NPC]).toMatchObject({ npc: true, owner: null });
    ok(s.dm('assignCharacter', { character: NPC, person: null }));
    expect(s.state.characters[NPC]?.npc).toBe(true);
  });

  it('is not given to the characters of a player who leaves', () => {
    const s = withNpc();
    ok(s.dm('removeMember', { person: ALICE }));
    expect(s.state.characters[HERO]).toMatchObject({ npc: false, owner: null });
  });
});

describe('how much of it a fight shows', () => {
  it('is what the command says, else the campaign’s; a character of the party is always seen', () => {
    expect(revealOf(fight('hidden'))).toBe('hidden');
    expect(revealOf(fight())).toBe('name');
    const s = withNpc();
    ok(s.dm('setSetting', { key: 'monsterReveal', value: 'band' }));
    ok(s.dm('startCombat', { combat: FIGHT, combatants: [{ kind: 'character', id: VEX, character: HERO, reveal: 'hidden' }] }));
    expect(revealOf(s, VEX)).toBe('name');
    ok(s.dm('addCombatant', { combat: FIGHT, combatant: fighter(), initiative: null }));
    expect(revealOf(s)).toBe('band');
  });

  it('changes as a monster’s does, and not for a character of the party', () => {
    const s = fight('hidden');
    const shown = ok(s.dm('revealMonster', { combat: FIGHT, combatant: RIVAL, reveal: 'band' }));
    expect(revealOf(s)).toBe('band');
    ok(s.dm('undo', { command: keyOf(shown) }));
    expect(revealOf(s)).toBe('hidden');
    expect(JSON.stringify(read(s))).not.toContain(RIVAL);
    expect(s.dm('revealMonster', { combat: FIGHT, combatant: VEX, reveal: 'hidden' }).reasons).toEqual([{ code: 'noCombatant' }]);
  });

  it('hidden, it is nowhere in what a player receives, and its turn is nobody’s they know', () => {
    const s = fight('hidden');
    ok(s.dm('nextTurn', { combat: FIGHT, from: null }));
    ok(s.dm('nextTurn', { combat: FIGHT, from: VEX }));
    const v = seen(s);
    expect(v.combat).toMatchObject({ turn: 'hidden', order: [VEX] });
    expect(Object.keys(v.combat?.combatants ?? {})).toEqual([VEX]);
    for (const secret of ['SECRET', NPC, RIVAL]) expect(JSON.stringify(v)).not.toContain(secret);
  });

  it('by name, it says how it stands and not its numbers; with the band, how hurt it is', () => {
    const s = fight('name');
    ok(s.dm('addCondition', { character: NPC, condition: PRONE }));
    ok(s.dm('applyDamage', { character: NPC, amount: 1 }));
    const named = { kind: 'character', character: NPC, initiative: null, name: 'SECRET Mara', down: false, conditions: [PRONE] };
    expect(seen(s).combat?.combatants[RIVAL]).toEqual(named);
    ok(s.dm('revealMonster', { combat: FIGHT, combatant: RIVAL, reveal: 'band' }));
    expect(seen(s).combat?.combatants[RIVAL]).toEqual({ ...named, band: 'hurt' });
    ok(s.dm('applyDamage', { character: NPC, amount: s.sheet(NPC).hitPoints.max - 1 }));
    expect(seen(s).combat?.combatants[RIVAL]).toMatchObject({ down: true, band: 'down' });
    expect(Object.keys(seen(s).characters)).toEqual([HERO]);
  });

  it('without a sheet there is no band, and it is not said to be down', () => {
    const s = fight('band');
    const v = seenBy(s, {});
    expect(v.combat?.combatants[RIVAL]).toEqual({ kind: 'character', character: NPC, initiative: null, name: 'SECRET Mara', down: false, conditions: [] });
  });

  it('given to a player during the fight, it is seen as theirs whatever it was', () => {
    const s = fight('hidden');
    ok(s.dm('assignCharacter', { character: NPC, person: ALICE }));
    expect(seen(s).combat).toMatchObject({ order: [VEX, RIVAL], combatants: { [RIVAL]: { character: NPC } } });
    expect(seen(s).combat?.combatants[RIVAL]).not.toHaveProperty('reveal');
    expect(s.dm('revealMonster', { combat: FIGHT, combatant: RIVAL, reveal: 'hidden' }).reasons).toEqual([{ code: 'noCombatant' }]);
  });
});

describe('a character marked, then given back by an undo', () => {
  it('is its player’s again, and never hidden from them', () => {
    const s = withHero();
    const taken = ok(s.dm('assignCharacter', { character: HERO, person: null }));
    ok(s.dm('setNpc', { character: HERO, npc: true }));
    ok(s.dm('startCombat', { combat: FIGHT, combatants: [{ kind: 'character', id: VEX, character: HERO, reveal: 'hidden' }] }));
    expect(seenBy(s, {}).combat?.order).toEqual([]);
    ok(s.dm('undo', { command: keyOf(taken) }));
    expect(s.state.characters[HERO]?.owner).toBe(ALICE);
    expect(seenBy(s, {}).combat?.order).toEqual([VEX]);
  });
});

describe('what it does to the others', () => {
  const bless = { source: { kind: 'entry', entry: BLESS }, cause: { character: NPC }, concentration: false, duration: null, lasts: 'removed' };

  it('an effect of its does not say whose it is, in the sheet or in the history', () => {
    const s = fight('hidden');
    ok(s.dm('nextTurn', { combat: FIGHT, from: null }));
    ok(s.dm('nextTurn', { combat: FIGHT, from: VEX }));
    ok(s.dm('addEffect', { targets: { [HERO]: 'eff_bless001' }, effect: bless, combat: FIGHT }));
    expect(s.state.characters[HERO]?.effects['eff_bless001']?.cause).toEqual({ character: NPC });
    expect(JSON.stringify(seen(s))).not.toContain(NPC);
    const entries = read(s);
    expect(entries.some((e) => e.type === 'addEffect')).toBe(true);
    for (const secret of ['SECRET', NPC, RIVAL]) expect(JSON.stringify(entries)).not.toContain(secret);
    ok(s.dm('endCombat', { combat: FIGHT }));
    for (const secret of ['SECRET', NPC, RIVAL]) expect(JSON.stringify([read(s), seen(s)])).not.toContain(secret);
  });

  it('the history names it on its turn once the players see it', () => {
    const s = fight('name');
    ok(s.dm('nextTurn', { combat: FIGHT, from: null }));
    ok(s.dm('nextTurn', { combat: FIGHT, from: VEX }));
    ok(s.dm('applyDamage', { character: HERO, amount: 1 }));
    expect(read(s).at(-1)?.turn?.of).toEqual({ character: NPC, name: 'SECRET Mara' });
  });
});

describe('what happens to it, in the history of the players', () => {
  const hit = (s: Session) => ok(s.dm('damageTargets', { combat: FIGHT, targets: [{ target: { character: NPC }, amount: 4 }, { target: { character: HERO }, amount: 2 }] }));

  it('is told as of a monster when they see it: its hit points and its conditions', () => {
    const s = fight('name');
    ok(s.dm('applyDamage', { character: NPC, amount: 3 }));
    expect(read(s).at(-1)).toMatchObject({ type: 'applyDamage', summary: { character: NPC } });
    expect(read(s).at(-1)?.summary).not.toHaveProperty('amount');
    ok(s.dm('addCondition', { character: NPC, condition: PRONE }));
    expect(read(s).at(-1)).toMatchObject({ type: 'addCondition', summary: { character: NPC } });
    hit(s);
    expect(read(s).at(-1)?.targets).toEqual([{ target: { character: NPC }, amount: 4 }, { target: { character: HERO }, amount: 2 }]);
  });

  it('is left out when it is hidden, and the rest of the event is told', () => {
    const s = fight('hidden');
    const before = read(s).length;
    ok(s.dm('applyDamage', { character: NPC, amount: 3 }));
    expect(read(s)).toHaveLength(before);
    hit(s);
    expect(read(s).at(-1)?.targets).toEqual([{ target: { character: HERO }, amount: 2 }]);
    expect(JSON.stringify(read(s))).not.toContain(NPC);
  });

  it('is only that: its slots, temporary hit points and death saves are the DM’s, and so is all of it out of a fight', () => {
    const s = fight('band');
    const before = read(s).length;
    ok(s.dm('spendSlot', { character: NPC, level: 1 }));
    ok(s.dm('setTempHp', { character: NPC, amount: 5 }));
    expect(read(s)).toHaveLength(before);
    ok(s.dm('endCombat', { combat: FIGHT }));
    const after = read(s).length;
    ok(s.dm('applyDamage', { character: NPC, amount: 6 }));
    expect(read(s)).toHaveLength(after);
  });
});

describe('an encounter with characters', () => {
  const prepare = (s: Session, characters: unknown, monsters: unknown[] = []) => s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters, characters });

  it('keeps who takes part and how much of them is seen', () => {
    const s = withNpc();
    ok(prepare(s, [{ character: NPC, reveal: 'hidden' }]));
    expect(encountersOf(s.state)[0]?.characters).toEqual([{ character: NPC, reveal: 'hidden' }]);
    ok(s.dm('prepareEncounter', { encounter: MILL, name: 'Mill', monsters: [] }));
    expect(encountersOf(s.state)[0]?.characters).toEqual([]);
  });

  it('refuses one that does not exist, one named twice, and more than fit in a fight', () => {
    const s = withNpc();
    const mara = { character: NPC, reveal: 'name' };
    expect(prepare(s, [{ character: 'chr_nobody01', reveal: 'name' }]).reasons).toEqual([{ code: 'noCharacter' }]);
    expect(prepare(s, [mara, mara]).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(prepare(s, [{ character: NPC, reveal: 'full' }]).reasons).toEqual([{ code: 'invalidArgs' }]);
    const wolves = { name: 'Wolf', monster: null, count: 20, reveal: 'name' };
    expect(prepare(s, [mara], [wolves, wolves]).reasons).toEqual([{ code: 'invalidArgs' }]);
    ok(prepare(s, [mara], [wolves, { ...wolves, count: 19 }]));
  });
});
