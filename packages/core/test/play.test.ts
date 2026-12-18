// Play commands through the pipeline: Vex is a level 1 warlock with Constitution 14, so 10 hit points and one d8.
import { describe, expect, it } from 'vitest';
import { commandKey, predict, type Command, type Fact } from '../src/index.ts';
import { alice, aliceView, bob, handlers, HERO, rules, withHero, type Session } from './session.ts';

const hero = (s: Session) => {
  const c = s.state.characters[HERO];
  if (!c) throw new Error('no hero');
  return c;
};
const key = (fact: Fact): string => commandKey(fact.command as Command);
const mine = (s: Session, type: string, args: Record<string, unknown> = {}): Fact => s.send(alice, type, { character: HERO, ...args });

describe('hit points', () => {
  it('damage takes temporary hit points first; healing stops at the maximum', () => {
    const s = withHero();
    expect(s.sheet(HERO).hitPoints.max).toBe(10);
    mine(s, 'setTempHp', { amount: 5 });
    expect(mine(s, 'applyDamage', { amount: 7 })).toMatchObject({
      status: 'accepted',
      effects: [
        { op: 'add', path: ['characters', HERO, 'hp', 'damage'], by: 2 },
        { op: 'add', path: ['characters', HERO, 'hp', 'temp'], by: -5 },
      ],
    });
    expect(mine(s, 'heal', { amount: 10 }).effects).toEqual([{ op: 'add', path: ['characters', HERO, 'hp', 'damage'], by: -2 }]);
    expect(hero(s).hp).toEqual({ damage: 0, temp: 0, bonusMax: 0 });
  });

  it('temporary hit points do not add up: the higher stays', () => {
    const s = withHero();
    mine(s, 'setTempHp', { amount: 5 });
    expect(mine(s, 'setTempHp', { amount: 3 })).toMatchObject({ status: 'accepted', effects: [] });
    mine(s, 'setTempHp', { amount: 8 });
    expect(hero(s).hp.temp).toBe(8);
  });

  it('damage at 0 is a failed death save, healing ends dying, and damage of the maximum past 0 kills', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 12 });
    expect(hero(s).hp.damage).toBe(10);
    expect(hero(s).deathSaves.failures).toBe(0);
    mine(s, 'applyDamage', { amount: 1 });
    expect(hero(s).deathSaves).toEqual({ successes: 0, failures: 1 });
    mine(s, 'heal', { amount: 3 });
    expect(hero(s).deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(hero(s).hp.damage).toBe(7);
    mine(s, 'applyDamage', { amount: 13 });
    expect(hero(s).deathSaves.failures).toBe(3);
    expect(mine(s, 'heal', { amount: 5 })).toMatchObject({ status: 'rejected', reasons: [{ code: 'dead' }] });
  });

  it('refuses amounts that are not whole numbers from 0, and characters that do not exist', () => {
    const s = withHero();
    expect(mine(s, 'applyDamage', { amount: -1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(mine(s, 'heal', { amount: '3' }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('heal', { character: 'chr_nobody01', amount: 1 }).reasons).toEqual([{ code: 'noCharacter' }]);
  });
});

describe('conditions and exhaustion', () => {
  it('adds a condition once and removes it', () => {
    const s = withHero();
    expect(mine(s, 'addCondition', { condition: 'srd52:condition/poisoned' }).effects).toHaveLength(1);
    expect(mine(s, 'addCondition', { condition: 'srd52:condition/poisoned' }).effects).toEqual([]);
    expect(Object.keys(hero(s).conditions)).toEqual(['srd52:condition/poisoned']);
    mine(s, 'removeCondition', { condition: 'srd52:condition/poisoned' });
    expect(hero(s).conditions).toEqual({});
    expect(mine(s, 'removeCondition', { condition: 'srd52:condition/poisoned' })).toMatchObject({ status: 'accepted', effects: [] });
  });

  it('refuses what is not a condition, and exhaustion, which has levels of its own', () => {
    const s = withHero();
    expect(mine(s, 'addCondition', { condition: 'srd52:class/wizard' }).reasons).toEqual([{ code: 'unknownContent' }]);
    expect(mine(s, 'addCondition', { condition: 'srd52:condition/exhaustion' }).reasons).toEqual([{ code: 'exhaustionLevels' }]);
    mine(s, 'setExhaustion', { level: 2 });
    mine(s, 'setExhaustion', { level: 1 });
    expect(hero(s).exhaustion).toBe(1);
    expect(mine(s, 'setExhaustion', { level: 7 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });
});

describe('heroic inspiration', () => {
  it('is gained once and used once; doing either again changes nothing', () => {
    const s = withHero();
    expect(mine(s, 'gainInspiration').effects).toEqual([{ op: 'add', path: ['characters', HERO, 'inspiration'], by: 1 }]);
    expect(mine(s, 'gainInspiration')).toMatchObject({ status: 'accepted', effects: [] });
    expect(mine(s, 'useInspiration').effects).toEqual([{ op: 'add', path: ['characters', HERO, 'inspiration'], by: -1 }]);
    expect(mine(s, 'useInspiration')).toMatchObject({ status: 'accepted', effects: [] });
    expect(hero(s).inspiration).toBe(0);
  });
});

describe('spell slots', () => {
  it('a slot is spent while there is one, and given back down to none', () => {
    const s = withHero();
    expect(mine(s, 'spendSlot', { level: 1 }).effects).toEqual([{ op: 'add', path: ['characters', HERO, 'slots', 'used', '1'], by: 1 }]);
    expect(mine(s, 'spendSlot', { level: 1 }).reasons).toEqual([{ code: 'noSlot' }]);
    expect(mine(s, 'spendSlot', { level: 2 }).reasons).toEqual([{ code: 'noSlot' }]);
    mine(s, 'restoreSlot', { level: 1 });
    expect(mine(s, 'restoreSlot', { level: 1 })).toMatchObject({ status: 'accepted', effects: [] });
    expect(hero(s).slots.used).toEqual({ 1: 0 });
  });

  it('a warlock with another casting class spends pact slots apart; a short rest gives back only those', () => {
    const s = withHero();
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/sorcerer' });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/sorcerer' });
    const sheet = s.sheet(HERO);
    expect(sheet.pactSlots).toEqual({ level: 1, count: 2 });
    mine(s, 'spendSlot', { pact: true });
    mine(s, 'spendSlot', { level: 1 });
    mine(s, 'shortRest');
    expect(hero(s).slots).toEqual({ used: { 1: 1 }, pactUsed: 0 });
  });

  it("a lone warlock's slots come back on a short rest", () => {
    const s = withHero();
    expect(mine(s, 'spendSlot', { pact: true }).reasons).toEqual([{ code: 'noSlot' }]);
    mine(s, 'spendSlot', { level: 1 });
    mine(s, 'shortRest');
    expect(hero(s).slots.used).toEqual({ 1: 0 });
  });
});

describe('rests', () => {
  it('a hit die heals its roll plus the Constitution modifier, up to the maximum, and runs out', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 3 });
    const spent = mine(s, 'spendHitDie', { die: 'd8', roll: 1 });
    expect(spent.status).toBe('accepted');
    expect(spent.rolls).toBeUndefined();
    expect(hero(s).hp.damage).toBe(0);
    expect(hero(s).hitDice.used).toEqual({ d8: 1 });
    expect(mine(s, 'spendHitDie', { die: 'd8', roll: 1 }).reasons).toEqual([{ code: 'noHitDie' }]);
    expect(mine(s, 'spendHitDie', { die: 'd6', roll: 1 }).reasons).toEqual([{ code: 'noHitDie' }]);
    expect(mine(s, 'spendHitDie', { die: 'd8', roll: 9 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('the table rolls the hit die when no roll is given, and records it', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 9 });
    const fact = mine(s, 'spendHitDie', { die: 'd8' });
    const rolled = fact.rolls?.[0]?.results[0] ?? 0;
    expect(fact.rolls).toEqual([{ expr: '1d8', results: [rolled], source: 'table' }]);
    expect(hero(s).hp.damage).toBe(Math.max(0, 9 - (rolled + 2)));
  });

  it('a long rest gives back hit points, slots and hit dice, ends temporary ones and one level of exhaustion', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 4 });
    mine(s, 'spendHitDie', { die: 'd8', roll: 1 });
    mine(s, 'applyDamage', { amount: 6 });
    mine(s, 'setTempHp', { amount: 4 });
    mine(s, 'spendSlot', { level: 1 });
    mine(s, 'setExhaustion', { level: 2 });
    mine(s, 'addCondition', { condition: 'srd52:condition/prone' });
    mine(s, 'longRest');
    const c = hero(s);
    expect(c.hp).toEqual({ damage: 0, temp: 0, bonusMax: 0 });
    expect(c.hitDice.used).toEqual({ d8: 0 });
    expect(c.slots.used).toEqual({ 1: 0 });
    expect(c.exhaustion).toBe(1);
    expect(Object.keys(c.conditions)).toEqual(['srd52:condition/prone']);
  });
});

describe('who may do what', () => {
  it("another player's change to a character waits for the DM; one to an unassigned character is refused", () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 5 });
    expect(s.send(bob, 'heal', { character: HERO, amount: 3 })).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(s.send(bob, 'applyDamage', { character: HERO, amount: 3 }).status).toBe('pending');
    s.dm('createCharacter', { id: 'chr_npc00001', name: 'Guard', species: 'srd52:species/human', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, class: 'srd52:class/fighter' });
    expect(s.send(alice, 'applyDamage', { character: 'chr_npc00001', amount: 3 })).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
  });
});

describe('undo', () => {
  it('a player undoes their own healing', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 6 });
    const healed = mine(s, 'heal', { amount: 4 });
    expect(s.send(alice, 'undo', { command: key(healed) }).status).toBe('accepted');
    expect(hero(s).hp.damage).toBe(6);
  });

  it('an undo that would pass the maximum stops there, and says so', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 8 });
    const healed = mine(s, 'heal', { amount: 5 });
    mine(s, 'applyDamage', { amount: 6 });
    expect(hero(s).hp.damage).toBe(9);
    expect(s.dm('undo', { command: key(healed) })).toMatchObject({
      status: 'accepted',
      reasons: [{ code: 'capped' }],
      effects: [{ op: 'add', path: ['characters', HERO, 'hp', 'damage'], by: 1 }],
    });
    expect(hero(s).hp.damage).toBe(10);
  });

  it('undoing a long rest puts back what it gave', () => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 4 });
    mine(s, 'spendSlot', { level: 1 });
    const rest = mine(s, 'longRest');
    s.send(alice, 'undo', { command: key(rest) });
    expect(hero(s).hp.damage).toBe(4);
    expect(hero(s).slots.used).toEqual({ 1: 1 });
  });
});

describe('prediction on the client matches the table', () => {
  it.each<[string, string, Record<string, unknown>, 'applied' | 'sent']>([
    ['damage', 'applyDamage', { amount: 3 }, 'applied'],
    ['healing', 'heal', { amount: 3 }, 'applied'],
    ['a condition', 'addCondition', { condition: 'srd52:condition/prone' }, 'applied'],
    ['a slot', 'spendSlot', { level: 1 }, 'applied'],
    ['a hit die rolled at the table', 'spendHitDie', { die: 'd8', roll: 4 }, 'applied'],
    ['a hit die the table rolls', 'spendHitDie', { die: 'd8' }, 'sent'],
    ['a long rest', 'longRest', {}, 'applied'],
    ['a slot that is not there', 'spendSlot', { level: 3 }, 'sent'],
  ])('%s', (_name, type, extra, expected) => {
    const s = withHero();
    mine(s, 'applyDamage', { amount: 5 });
    const args = { character: HERO, ...extra };
    const predicted = predict(aliceView(s), { type, v: 1, args }, handlers, rules);
    expect(predicted.kind).toBe(expected);
    const fact = s.send(alice, type, args);
    if (predicted.kind === 'applied') expect(fact).toMatchObject({ status: 'accepted', effects: predicted.effects });
  });
});

describe('a bonus to the hit point maximum', () => {
  it('counts for damage and healing', () => {
    const s = withHero();
    const c = hero(s);
    s.state = { ...s.state, characters: { ...s.state.characters, [HERO]: { ...c, hp: { ...c.hp, bonusMax: 5 } } } };
    mine(s, 'applyDamage', { amount: 12 });
    expect(hero(s).hp.damage).toBe(12);
    mine(s, 'heal', { amount: 20 });
    expect(hero(s).hp.damage).toBe(0);
  });
});
