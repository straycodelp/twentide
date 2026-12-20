// Counters spent and given back by hand, those filled in play, and the death saves.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commandKey, createHandlers, createRulesCheck, srdEngine, predict, sheetOf, type Command, type Fact } from '../src/index.ts';
import { alice, ALICE, aliceView, bob, campaign, create, handlers, HERO, rules, withHero, type Session } from './session.ts';

const MONK = 'srd52:class/monk';
const FOCUS = 'focus:monk';
const ARCANUM = 'mysticArcanum6:warlock';
const key = (fact: Fact): string => commandKey(fact.command as Command);
const mine = (s: Session, type: string, args: Record<string, unknown> = {}): Fact => s.send(alice, type, { character: HERO, ...args });
const hero = (s: Session) => {
  const c = s.state.characters[HERO];
  if (!c) throw new Error('no hero');
  return c;
};

/** Vex as a `cls` of `level`, played by Alice. */
function leveled(cls: string, level: number): Session {
  const s = campaign();
  s.dm('createCharacter', create({ class: cls }));
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  for (let at = 2; at <= level; at++) s.dm('gainLevel', { character: HERO, class: cls });
  return s;
}

describe('a counter moved by hand', () => {
  it('spends several points at once, refuses more than are left, and gives back up to the maximum', () => {
    const s = leveled(MONK, 5);
    expect(mine(s, 'useResource', { resource: FOCUS, amount: 3 })).toMatchObject({ status: 'accepted' });
    expect(hero(s).resources[FOCUS]).toEqual({ used: 3 });
    expect(mine(s, 'useResource', { resource: FOCUS, amount: 3 })).toMatchObject({ status: 'rejected', reasons: [{ code: 'noUsesLeft', params: { left: 2 } }] });
    mine(s, 'useResource', { resource: FOCUS, amount: 2 });
    mine(s, 'restoreResource', { resource: FOCUS, amount: 1 });
    expect(hero(s).resources[FOCUS]).toEqual({ used: 4 });
    mine(s, 'restoreResource', { resource: FOCUS, amount: 100 });
    expect(hero(s).resources[FOCUS]).toEqual({ used: 0 });
    expect(mine(s, 'restoreResource', { resource: FOCUS, amount: 1 })).toMatchObject({ status: 'accepted', effects: [] });
  });

  it('refuses a counter the sheet does not have, and amounts that are not whole numbers from 1', () => {
    const s = leveled(MONK, 5);
    for (const type of ['useResource', 'restoreResource']) {
      expect(mine(s, type, { resource: 'rage:barbarian', amount: 1 }).reasons).toEqual([{ code: 'noResource' }]);
      expect(mine(s, type, { resource: '__proto__', amount: 1 }).reasons).toEqual([{ code: 'noResource' }]);
      for (const amount of [0, -1, '1']) expect(mine(s, type, { resource: FOCUS, amount }).reasons).toEqual([{ code: 'invalidArgs' }]);
    }
  });

  it('counts what is left from a maximum forced lower since', () => {
    const s = leveled(MONK, 5);
    mine(s, 'useResource', { resource: FOCUS, amount: 5 });
    s.dm('setOverride', { character: HERO, key: `resource.${FOCUS}`, value: 2 });
    expect(mine(s, 'useResource', { resource: FOCUS, amount: 1 }).status).toBe('rejected');
    mine(s, 'restoreResource', { resource: FOCUS, amount: 1 });
    expect(hero(s).resources[FOCUS]).toEqual({ used: 1 });
  });

  it("is play on one's own character and waits for the DM on another's", () => {
    const s = leveled(MONK, 5);
    expect(s.send(bob, 'useResource', { character: HERO, resource: FOCUS, amount: 1 })).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(s.dm('useResource', { character: HERO, resource: FOCUS, amount: 1 }).status).toBe('accepted');
  });

  it('is undone alone, the first use too after others followed', () => {
    const s = leveled(MONK, 5);
    const first = mine(s, 'useResource', { resource: FOCUS, amount: 2 });
    const second = mine(s, 'useResource', { resource: FOCUS, amount: 1 });
    expect(s.send(alice, 'undo', { command: key(first) }).status).toBe('accepted');
    expect(hero(s).resources[FOCUS]).toEqual({ used: 1 });
    expect(s.send(alice, 'undo', { command: key(second) }).status).toBe('accepted');
    expect(hero(s).resources[FOCUS]).toEqual({ used: 0 });
  });

  it('an undo of the first use after a rest gave it back is capped', () => {
    const s = leveled(MONK, 5);
    const first = mine(s, 'useResource', { resource: FOCUS, amount: 2 });
    mine(s, 'shortRest');
    expect(s.send(alice, 'undo', { command: key(first) })).toMatchObject({ status: 'accepted', reasons: [{ code: 'capped' }], effects: [] });
    expect(hero(s).resources[FOCUS]).toEqual({ used: 0 });
  });

  it('is predicted as the table applies it', () => {
    const s = leveled(MONK, 5);
    const args = { character: HERO, resource: FOCUS, amount: 2 };
    const predicted = predict(aliceView(s), { type: 'useResource', v: 1, args }, handlers, rules);
    expect(predicted).toEqual({ kind: 'applied', effects: s.send(alice, 'useResource', args).effects });
  });
});

describe('every counter of the SRD classes comes back on its own rest', () => {
  const classes = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
  it.each(classes)('%s', (slug) => {
    const s = leveled(`srd52:class/${slug}`, 17);
    const counters = s.sheet(HERO).resources;
    for (const r of counters) expect(mine(s, 'useResource', { resource: r.id, amount: r.max }).status).toBe('accepted');
    mine(s, 'shortRest');
    for (const r of counters) {
      const back = r.recovery === 'short' ? r.max : Math.min(r.max, r.shortRegain ?? 0);
      expect([r.id, hero(s).resources[r.id]?.used]).toEqual([r.id, r.max - back]);
    }
    mine(s, 'longRest');
    for (const r of counters) expect([r.id, hero(s).resources[r.id]?.used]).toEqual([r.id, 0]);
  });

  it('has counters to check: the warlock has its arcana', () => {
    expect(leveled('srd52:class/warlock', 11).sheet(HERO).resources.map((r) => r.id)).toContain(ARCANUM);
  });
});

// Points gained by hitting, at most three; a reserve two entries fill; and what the short rest empties.
const uses = (over: Record<string, unknown>) => ({ type: 'uses', term: 3, recharge: 'long', pool: true, ...over });
const filled = (name: string, over: Record<string, unknown> = {}) => ({ kind: 'trait', text: { en: { name } }, data: { fills: 'play' }, rules: { effects: [uses(over)] } });
const granted = ['tide', 'breath', 'stars'].map((slug) => `table:trait/${slug}`);
const tablePack = {
  kind: 'pack',
  format: 1,
  id: 'table',
  version: '1.0.0',
  title: { en: 'Test' },
  licence: 'private',
  visibility: 'players',
  languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' },
  requires: [{ id: 'srd52', version: '1.0.0' }],
  entries: {
    'table:species/diver': { kind: 'species', text: { en: { name: 'Diver' } }, data: { size: 'medium', speed: 30 }, rules: { effects: granted.map((id) => ({ type: 'trait', id })) } },
    'table:trait/tide': filled('Tide'),
    'table:trait/breath': filled('Breath', { recharge: 'short' }),
    'table:trait/stars': filled('Stars', { reserve: 'stars', term: 2 }),
  },
};
const TIDE = 'uses:table:trait/tide';
const BREATH = 'uses:table:trait/breath';
const STARS = 'reserve:stars';

describe('a counter filled in play', () => {
  const packs = srdEngine.loadPacks([JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.13.twentide.json', import.meta.url), 'utf8')), tablePack]);
  const table = createHandlers(srdEngine, packs);
  const diver = (): Session => {
    const s = campaign(table, createRulesCheck(srdEngine, packs));
    expect(s.dm('createCharacter', create({ species: 'table:species/diver', class: MONK }))).toMatchObject({ status: 'accepted' });
    s.dm('assignCharacter', { character: HERO, person: ALICE });
    return s;
  };
  const held = (s: Session, id: string): number | undefined => hero(s).resources[id]?.held;

  it('says so on the sheet, a reserve too; the others do not', () => {
    const sheet = sheetOf(srdEngine, packs, hero(diver()));
    expect(sheet?.resources.filter((r) => r.fills === 'play').map((r) => r.id).toSorted()).toEqual([STARS, BREATH, TIDE].toSorted());
  });

  it('starts empty, fills up to its maximum, and is spent down to none', () => {
    const s = diver();
    expect(mine(s, 'useResource', { resource: TIDE, amount: 1 })).toMatchObject({ status: 'rejected', reasons: [{ code: 'noUsesLeft', params: { left: 0 } }] });
    mine(s, 'restoreResource', { resource: TIDE, amount: 1 });
    mine(s, 'restoreResource', { resource: TIDE, amount: 1 });
    expect(held(s, TIDE)).toBe(2);
    mine(s, 'restoreResource', { resource: TIDE, amount: 5 });
    expect(held(s, TIDE)).toBe(3);
    mine(s, 'useResource', { resource: TIDE, amount: 2 });
    expect(hero(s).resources[TIDE]).toEqual({ used: 0, held: 1 });
  });

  it('is emptied by the rest of its recovery', () => {
    const s = diver();
    for (const resource of [TIDE, BREATH, STARS]) mine(s, 'restoreResource', { resource, amount: 2 });
    mine(s, 'shortRest');
    expect([held(s, TIDE), held(s, BREATH), held(s, STARS)]).toEqual([2, 0, 2]);
    const rest = mine(s, 'longRest');
    expect([held(s, TIDE), held(s, BREATH), held(s, STARS)]).toEqual([0, 0, 0]);
    s.send(alice, 'undo', { command: key(rest) });
    expect([held(s, TIDE), held(s, STARS)]).toEqual([2, 2]);
  });

  it('undoes the first point after a second was gained, and stops an undo at the maximum', () => {
    const s = diver();
    const first = mine(s, 'restoreResource', { resource: TIDE, amount: 1 });
    mine(s, 'restoreResource', { resource: TIDE, amount: 1 });
    s.send(alice, 'undo', { command: key(first) });
    expect(held(s, TIDE)).toBe(1);
    const spent = mine(s, 'useResource', { resource: TIDE, amount: 1 });
    mine(s, 'restoreResource', { resource: TIDE, amount: 3 });
    expect(s.send(alice, 'undo', { command: key(spent) }).reasons).toEqual([{ code: 'capped' }]);
    expect(held(s, TIDE)).toBe(3);
  });

  it('has no uses spent to correct', () => {
    expect(diver().dm('correct', { character: HERO, field: 'resourceUsed', resource: TIDE, from: 0, to: 1 }).reasons).toEqual([{ code: 'noResource' }]);
  });
});

describe('death saves', () => {
  const dying = (): Session => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 10 });
    return s;
  };
  const saves = (s: Session) => hero(s).deathSaves;
  const roll = (s: Session, n: number, extra: Record<string, unknown> = {}): Fact => mine(s, 'rollDeathSave', { roll: n, ...extra });

  it('10 or more succeeds, less fails, a 1 fails twice; three successes are stable', () => {
    const s = dying();
    roll(s, 10);
    roll(s, 9);
    expect(saves(s)).toEqual({ successes: 1, failures: 1 });
    roll(s, 19);
    roll(s, 12);
    expect(saves(s)).toEqual({ successes: 3, failures: 1 });
    expect(roll(s, 12).reasons).toEqual([{ code: 'notDying' }]);
    const unlucky = dying();
    roll(unlucky, 1);
    expect(saves(unlucky).failures).toBe(2);
    roll(unlucky, 1);
    expect(saves(unlucky).failures).toBe(3);
    expect(roll(unlucky, 20).reasons).toEqual([{ code: 'dead' }]);
  });

  it('a 20 gives back one hit point and clears the saves, and one undo takes it all back', () => {
    const s = dying();
    roll(s, 2);
    const up = roll(s, 20);
    expect(hero(s).hp.damage).toBe(9);
    expect(saves(s)).toEqual({ successes: 0, failures: 0 });
    s.send(alice, 'undo', { command: key(up) });
    expect(hero(s).hp.damage).toBe(10);
    expect(saves(s)).toEqual({ successes: 0, failures: 1 });
  });

  it('counts a bonus and exhaustion in the total, never in a 1 or a 20', () => {
    const s = dying();
    roll(s, 8, { bonus: 2 });
    expect(saves(s)).toEqual({ successes: 1, failures: 0 });
    mine(s, 'setExhaustion', { level: 1 });
    roll(s, 11);
    expect(saves(s)).toEqual({ successes: 1, failures: 1 });
    roll(s, 19, { bonus: 10 });
    expect(hero(s).hp.damage).toBe(10);
    roll(s, 1, { bonus: 30 });
    expect(saves(s).failures).toBe(3);
  });

  it('the table rolls without a roll, and records it', () => {
    const fact = mine(dying(), 'rollDeathSave');
    expect(fact.rolls).toEqual([{ expr: '1d20', results: [expect.any(Number)], source: 'table' }]);
  });

  it('refuses one who is not at 0, and rolls no d20 has', () => {
    expect(roll(withHero(), 12).reasons).toEqual([{ code: 'notDying' }]);
    for (const n of [0, 21]) expect(roll(dying(), n).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('a critical hit at 0 fails twice; on one still standing it changes nothing', () => {
    const s = dying();
    mine(s, 'applyDamage', { amount: 1, critical: true });
    expect(saves(s).failures).toBe(2);
    const standing = withHero();
    mine(standing, 'applyDamage', { amount: 10, critical: true });
    expect(saves(standing).failures).toBe(0);
    const shielded = dying();
    mine(shielded, 'setTempHp', { amount: 5 });
    mine(shielded, 'applyDamage', { amount: 3, critical: true });
    expect(saves(shielded).failures).toBe(0);
  });

  it('stabilizing ends the saves; damage starts them over; healing ends it', () => {
    const s = dying();
    roll(s, 5);
    expect(mine(s, 'stabilize').status).toBe('accepted');
    expect(mine(s, 'stabilize')).toMatchObject({ status: 'accepted', effects: [] });
    expect(roll(s, 12).reasons).toEqual([{ code: 'notDying' }]);
    mine(s, 'applyDamage', { amount: 1 });
    expect(saves(s)).toEqual({ successes: 0, failures: 1 });
    mine(s, 'stabilize');
    mine(s, 'heal', { amount: 1 });
    expect(saves(s)).toEqual({ successes: 0, failures: 0 });
    expect(mine(s, 'stabilize').reasons).toEqual([{ code: 'notDying' }]);
  });

  it("another player's stabilizing waits for the DM, and the dead are past it", () => {
    const s = dying();
    expect(s.send(bob, 'stabilize', { character: HERO }).status).toBe('pending');
    roll(s, 1);
    roll(s, 1);
    expect(mine(s, 'stabilize').reasons).toEqual([{ code: 'dead' }]);
  });
});
