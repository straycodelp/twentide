// Experience points: the setting, awards to several characters, the level that is due, corrections and undo.
import { describe, expect, it } from 'vitest';
import { characterFile, commandKey, EXPERIENCE_BY_LEVEL, experienceOf, history, levelsDue, MAX_EXPERIENCE, nextLevelAt, predict, readCharacterFile, type Character, type Fact } from '../src/index.ts';
import { ALICE, alice, aliceView, bob, BOB, create, handlers, HERO, rules, withHero, type Session } from './session.ts';

const CLERIC = 'chr_cleric01';
const WARLOCK = 'srd52:class/warlock';

/** Vex (Alice) and Sef (Bob), both of level 1. */
function party(): Session {
  const s = withHero();
  s.dm('createCharacter', create({ id: CLERIC, name: 'Sef', class: 'srd52:class/cleric' }));
  s.dm('assignCharacter', { character: CLERIC, person: BOB });
  return s;
}

const of = (s: Session, id: string = HERO): Character => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no character ${id}`);
  return c;
};
const to = (character: string, amount: number) => ({ target: { character }, amount });
const award = (s: Session, ...targets: ReturnType<typeof to>[]): Fact => s.dm('gainExperience', { targets });
const undo = (s: Session, f: Fact): Fact => s.dm('undo', { command: f.command ? commandKey(f.command) : '' });
const level = (s: Session, times = 1): void => {
  for (let i = 0; i < times; i += 1) expect(s.dm('gainLevel', { character: HERO, class: WARLOCK }).status).toBe('accepted');
};

describe('the setting', () => {
  it('is levels until the DM chooses experience, and a campaign back on levels keeps no field', () => {
    const s = party();
    expect(aliceView(s).campaign.settings).not.toHaveProperty('advancement');
    expect(s.dm('setSetting', { key: 'advancement', value: 'levels' }).effects).toEqual([]);
    expect(s.dm('setSetting', { key: 'advancement', value: 'experience' }).status).toBe('accepted');
    expect(aliceView(s).campaign.settings.advancement).toBe('experience');
    s.dm('setSetting', { key: 'advancement', value: 'levels' });
    expect(s.state.campaign.settings).not.toHaveProperty('advancement');
    expect(s.dm('setSetting', { key: 'advancement', value: 'points' }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });
});

describe('the level that is due', () => {
  it('comes when the total reaches the number of the next level, and more than one can be due', () => {
    expect(EXPERIENCE_BY_LEVEL).toHaveLength(20);
    const s = party();
    award(s, to(HERO, 299));
    expect([levelsDue(of(s)), nextLevelAt(of(s))]).toEqual([0, 300]);
    award(s, to(HERO, 1));
    expect(levelsDue(of(s))).toBe(1);
    award(s, to(HERO, 600));
    expect(levelsDue(of(s))).toBe(2);
    level(s);
    expect([levelsDue(of(s)), nextLevelAt(of(s))]).toEqual([1, 900]);
  });

  it('is never due past level 20', () => {
    const c = { ...of(party()), classes: [{ class: WARLOCK, subclass: null, levels: 20, hpRolls: [] }], experience: MAX_EXPERIENCE };
    expect([levelsDue(c), nextLevelAt(c)]).toEqual([0, null]);
  });

  it('a character has at least the experience of its level, however the level came', () => {
    const s = party();
    level(s, 4);
    expect(of(s).experience).toBe(6500);
    award(s, to(HERO, 7500));
    expect([experienceOf(of(s)), levelsDue(of(s))]).toEqual([14_000, 1]);
  });
});

describe('gainExperience', () => {
  it('gives several characters their amounts in one fact, and one undo takes it back', () => {
    const s = party();
    const f = award(s, to(HERO, 300), to(CLERIC, 150));
    expect([experienceOf(of(s)), experienceOf(of(s, CLERIC))]).toEqual([300, 150]);
    const later = award(s, to(HERO, 50));
    expect(undo(s, f).status).toBe('accepted');
    expect([experienceOf(of(s)), experienceOf(of(s, CLERIC))]).toEqual([50, 0]);
    expect(undo(s, later).status).toBe('accepted');
    expect(experienceOf(of(s))).toBe(0);
  });

  it('the first award above the level is undone under a later one, which keeps its points', () => {
    const s = party();
    level(s, 4);
    const first = award(s, to(HERO, 100), to(CLERIC, 100));
    award(s, to(HERO, 200), to(CLERIC, 200));
    expect(undo(s, first)).toMatchObject({ status: 'accepted' });
    expect([of(s).experience, of(s, CLERIC).experience]).toEqual([6700, 200]);
  });

  it('an undo stops at the total of a level gained since', () => {
    const s = party();
    const f = award(s, to(HERO, 300));
    level(s);
    expect(undo(s, f).reasons).toEqual([{ code: 'capped' }]);
    expect([of(s).experience, levelsDue(of(s))]).toEqual([300, 0]);
  });

  it('refuses the whole award for one unknown character, named, and what makes no sense', () => {
    const s = party();
    expect(award(s, to(HERO, 10), to('chr_nobody01', 10)).reasons).toEqual([{ code: 'noCharacter', params: { character: 'chr_nobody01' } }]);
    expect(of(s).experience).toBe(0);
    for (const targets of [[], [to(HERO, 0)], [to(HERO, -5)], [to(HERO, 5), to(HERO, 5)], [{ target: { combatant: 'cbt_goblin01' }, amount: 5 }]]) {
      expect(s.dm('gainExperience', { targets }).reasons).toEqual([{ code: 'invalidArgs' }]);
    }
  });

  it('stops at the highest total a character may have', () => {
    const s = party();
    award(s, to(HERO, MAX_EXPERIENCE));
    award(s, to(HERO, 5));
    expect(of(s).experience).toBe(MAX_EXPERIENCE);
  });

  it("waits for the DM when a player asks, for themselves or for another", () => {
    const s = party();
    expect(s.send(alice, 'gainExperience', { targets: [to(HERO, 50)] }).status).toBe('pending');
    expect(s.send(alice, 'gainExperience', { targets: [to(CLERIC, 50)] }).status).toBe('pending');
  });

  it("a player reads their own amount alone, on the sheet and in the history, and never another's total", () => {
    const s = party();
    award(s, to(HERO, 300), to(CLERIC, 150));
    const seen = aliceView(s);
    expect(seen.characters[HERO]).toHaveProperty('experience', 300);
    expect(seen.characters[CLERIC]).not.toHaveProperty('experience');
    const entry = history(s.state, s.facts, { person: ALICE, isDm: false, session: 'open' }, { categoryOf: (type) => handlers[type]?.category }).at(-1);
    expect(entry).toMatchObject({ type: 'gainExperience', targets: [to(HERO, 300)] });
    expect(entry?.targets).toHaveLength(1);
  });
});

describe('who may give points and take levels', () => {
  const allow = (s: Session, category: string, value = 'yes') => expect(s.dm('setPermissions', { category, scope: 'mine', value }).status).toBe('accepted');
  const up = { character: HERO, class: WARLOCK };

  it('points follow the permission of new items, not that of levels', () => {
    const s = party();
    allow(s, 'advance');
    expect(s.send(alice, 'gainExperience', { targets: [to(HERO, 50)] }).status).toBe('pending');
    allow(s, 'acquire');
    expect(s.send(alice, 'gainExperience', { targets: [to(HERO, 50)] }).status).toBe('accepted');
  });

  it("others never read of a player's points, even given in plain sight", () => {
    const s = party();
    allow(s, 'acquire');
    s.send(bob, 'gainExperience', { targets: [to(CLERIC, 50)] });
    const seen = history(s.state, s.facts, { person: ALICE, isDm: false, session: 'open' }, { categoryOf: (type) => handlers[type]?.category });
    expect(seen.filter((e) => e.type === 'gainExperience')).toEqual([]);
  });

  it('a level that is due passes; one that is not waits for the DM, whose own is noted as an exception', () => {
    const s = party();
    s.dm('setSetting', { key: 'advancement', value: 'experience' });
    allow(s, 'advance');
    const asked = s.send(alice, 'gainLevel', up);
    expect(asked).toMatchObject({ status: 'pending', reasons: [{ code: 'rules' }], exceptions: ['levelNotDue'] });
    expect(predict(aliceView(s), { type: 'gainLevel', v: 1, args: up }, handlers, rules)).toEqual({ kind: 'waiting' });
    award(s, to(HERO, 300));
    const due = s.send(alice, 'gainLevel', up);
    expect(due.status).toBe('accepted');
    expect(due.exceptions).toBeUndefined();
    expect(s.dm('gainLevels', { levels: [up] })).toMatchObject({ status: 'accepted', exceptions: ['levelNotDue'] });
  });

  it('nothing is due where the DM gives the levels', () => {
    const s = party();
    allow(s, 'advance');
    const f = s.send(alice, 'gainLevel', up);
    expect(f.status).toBe('accepted');
    expect(f.exceptions).toBeUndefined();
  });
});

describe('a level given before its points', () => {
  /** Vex at level 3 with 1,000 points. */
  function third(): Session {
    const s = party();
    award(s, to(HERO, 1000));
    level(s, 2);
    expect(of(s)).toMatchObject({ experience: 1000, experienceLent: {} });
    return s;
  }

  it('adds what is missing, and its undo takes that alone, awards since included', () => {
    const s = third();
    const early = s.dm('gainLevel', { character: HERO, class: WARLOCK });
    expect(of(s)).toMatchObject({ experience: 2700, experienceLent: { 4: 1700 } });
    award(s, to(HERO, 200));
    expect(undo(s, early).status).toBe('accepted');
    expect(of(s)).toMatchObject({ experience: 1200, experienceLent: {} });
    expect(levelsDue(of(s))).toBe(0);
  });

  it('gives the points back when the level is taken away, and the undo of that restores both', () => {
    const s = third();
    level(s);
    award(s, to(HERO, 200));
    const taken = s.dm('removeLevel', { character: HERO, class: WARLOCK });
    expect(of(s)).toMatchObject({ experience: 1200, experienceLent: {} });
    expect(undo(s, taken).status).toBe('accepted');
    expect(of(s)).toMatchObject({ experience: 2900, experienceLent: { 4: 1700 } });
  });

  it('leaves the points earned when a level that was due is taken away', () => {
    const s = third();
    s.dm('removeLevel', { character: HERO, class: WARLOCK });
    expect([of(s).experience, levelsDue(of(s))]).toEqual([1000, 1]);
  });

  it('counts the levels of every class, and the level of the whole party', () => {
    const s = third();
    s.dm('setAbilities', { character: HERO, abilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } });
    expect(s.dm('gainLevels', { levels: [{ character: HERO, class: 'srd52:class/cleric' }, { character: CLERIC, class: 'srd52:class/cleric' }] }).status).toBe('accepted');
    expect(of(s)).toMatchObject({ experience: 2700, experienceLent: { 4: 1700 } });
    expect(of(s, CLERIC)).toMatchObject({ experience: 300, experienceLent: { 2: 300 } });
    s.dm('removeLevel', { character: HERO, class: WARLOCK });
    expect(of(s)).toMatchObject({ experience: 1000, experienceLent: {} });
  });
});

describe('correcting the total', () => {
  it('moves it from the value shown, never under that of the level', () => {
    const s = party();
    level(s, 4);
    const correct = (from: number, value: number) => s.dm('correct', { character: HERO, field: 'experience', from, to: value });
    expect(correct(6500, 8250).status).toBe('accepted');
    expect(of(s).experience).toBe(8250);
    expect(correct(8250, 7000).status).toBe('accepted');
    expect(of(s).experience).toBe(7000);
    expect(correct(7000, 6000).reasons?.[0]?.code).toBe('outOfRange');
    expect(s.send(bob, 'correct', { character: HERO, field: 'experience', from: 7000, to: 7100 }).status).toBe('rejected');
  });
});

describe('an exported character', () => {
  it('carries its experience', () => {
    const s = party();
    award(s, to(HERO, 300));
    const read = readCharacterFile(JSON.stringify(characterFile([of(s)])));
    expect(read.problem === null && read.characters[0]?.experience).toBe(300);
  });
});
