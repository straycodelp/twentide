// Inventory commands through the pipeline, and what they change on the derived sheet.
import { describe, expect, it } from 'vitest';
import { commandKey, predict, type Command } from '../src/index.ts';
import { alice, aliceView, bob, handlers, HERO, rules, withHero, type Session } from './session.ts';

const mine = (s: Session, type: string, args: Record<string, unknown> = {}) => s.send(alice, type, { character: HERO, ...args });
const hero = (s: Session) => {
  const c = s.state.characters[HERO];
  if (!c) throw new Error('no hero');
  return c;
};

/** Vex with an item given by the DM under `id`. */
function given(item: string, id: string, quantity = 1): Session {
  const s = withHero();
  const fact = s.dm('addItem', { character: HERO, id, item, quantity });
  if (fact.status !== 'accepted') throw new Error(JSON.stringify(fact.reasons));
  return s;
}

describe('items', () => {
  it('an item enters unequipped and unattuned, and leaves in part or whole', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01', 3);
    expect(hero(s).inventory['itm_dagger01']).toEqual({ entry: 'srd52:item/dagger', shownAs: null, quantity: 3, charges: 0, used: 0, equipped: false, attuned: false });
    mine(s, 'removeItem', { instance: 'itm_dagger01', quantity: 1 });
    expect(hero(s).inventory['itm_dagger01']?.quantity).toBe(2);
    expect(mine(s, 'removeItem', { instance: 'itm_dagger01', quantity: 3 }).reasons).toEqual([{ code: 'notEnough' }]);
    mine(s, 'removeItem', { instance: 'itm_dagger01', quantity: 2 });
    expect(hero(s).inventory).toEqual({});
  });

  it('more of an item adds to the same instance, up to the most one can hold', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01', 3);
    s.dm('gainItem', { character: HERO, instance: 'itm_dagger01', quantity: 2 });
    expect(hero(s).inventory['itm_dagger01']?.quantity).toBe(5);
    expect(s.dm('gainItem', { character: HERO, instance: 'itm_dagger01', quantity: 9_996 }).reasons).toMatchObject([{ code: 'outOfRange' }]);
    expect(s.dm('gainItem', { character: HERO, instance: 'itm_nothing1', quantity: 1 }).reasons).toEqual([{ code: 'noItem' }]);
  });

  it('a player asks before giving themselves more, as for a new item', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01');
    expect(mine(s, 'gainItem', { instance: 'itm_dagger01', quantity: 1 })).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(hero(s).inventory['itm_dagger01']?.quantity).toBe(1);
  });

  it('refuses an entry that is not an item, an id already used and an item that is not there', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01');
    expect(s.dm('addItem', { character: HERO, id: 'itm_spell001', item: 'srd52:spell/fireball', quantity: 1 }).reasons).toEqual([{ code: 'unknownContent' }]);
    expect(s.dm('addItem', { character: HERO, id: 'itm_dagger01', item: 'srd52:item/dagger', quantity: 1 }).reasons).toEqual([{ code: 'exists' }]);
    expect(mine(s, 'equip', { instance: 'itm_nothing1' }).reasons).toEqual([{ code: 'noItem' }]);
    expect(s.dm('addItem', { character: HERO, id: 'bad', item: 'srd52:item/dagger', quantity: 1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });
});

describe('armor class and attacks', () => {
  it('counts armor and a shield once equipped, and a shield only with training (2024)', () => {
    const s = withHero();
    expect(s.sheet(HERO).armorClass).toBe(12);
    s.dm('addItem', { character: HERO, id: 'itm_leather1', item: 'srd52:item/leather-armor', quantity: 1 });
    s.dm('addItem', { character: HERO, id: 'itm_shield01', item: 'srd52:item/shield', quantity: 1 });
    expect(s.sheet(HERO).armorClass).toBe(12);
    mine(s, 'equip', { instance: 'itm_leather1' });
    mine(s, 'equip', { instance: 'itm_shield01' });
    // A warlock has no shield training: the shield adds nothing.
    expect(s.sheet(HERO).armorClass).toBe(13);

    s.dm('createCharacter', { id: 'chr_fighter1', name: 'Bram', species: 'srd52:species/human', background: 'srd52:background/soldier', abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }, class: 'srd52:class/fighter' });
    for (const [id, item] of [['itm_plate001', 'srd52:item/plate-armor'], ['itm_shield02', 'srd52:item/shield']] as const) {
      s.dm('addItem', { character: 'chr_fighter1', id, item, quantity: 1 });
      s.dm('equip', { character: 'chr_fighter1', instance: id });
    }
    expect(s.sheet('chr_fighter1').armorClass).toBe(20);
    s.dm('unequip', { character: 'chr_fighter1', instance: 'itm_shield02' });
    expect(s.sheet('chr_fighter1').armorClass).toBe(18);
  });

  it('a magic item that asks for attunement works only once attuned', () => {
    const s = given('srd52:item/cloak-of-protection', 'itm_cloak001');
    mine(s, 'equip', { instance: 'itm_cloak001' });
    expect(s.sheet(HERO).armorClass).toBe(12);
    mine(s, 'attune', { instance: 'itm_cloak001' });
    expect(s.sheet(HERO).armorClass).toBe(13);
    expect(s.sheet(HERO).saves.str.bonus).toBe(s.sheet(HERO).abilities.str.modifier + 1);
    expect(s.sheet(HERO).attunement).toEqual({ used: 1, max: 3 });
  });

  it('refuses attunement to an item that does not ask for it', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01');
    expect(mine(s, 'attune', { instance: 'itm_dagger01' }).reasons).toEqual([{ code: 'noAttunement' }]);
  });

  it('a fourth attuned item breaks a rule: the player waits for the DM', () => {
    const s = withHero();
    const ids = ['itm_ring0001', 'itm_ring0002', 'itm_ring0003', 'itm_ring0004'];
    for (const id of ids) s.dm('addItem', { character: HERO, id, item: 'srd52:item/ring-of-protection', quantity: 1 });
    for (const id of ids.slice(0, 3)) expect(mine(s, 'attune', { instance: id }).status).toBe('accepted');
    expect(mine(s, 'attune', { instance: 'itm_ring0004' })).toMatchObject({ status: 'pending', reasons: [{ code: 'rules' }] });
  });

  it('an equipped weapon shows its attack bonus and damage', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01');
    mine(s, 'equip', { instance: 'itm_dagger01' });
    const dagger = s.sheet(HERO).attacks.find((a) => a.source === 'srd52:item/dagger');
    // Finesse: Dexterity +2, and a warlock is proficient with simple weapons (+2).
    expect(dagger).toMatchObject({ kind: 'weapon', ability: 'dex', attackBonus: 4, proficient: true, damage: { dice: '1d4', bonus: 2, type: 'piercing' } });
  });
});

describe('new items and coins', () => {
  it('a player asks for them by default; the DM can let them in', () => {
    const s = withHero();
    expect(mine(s, 'addItem', { id: 'itm_sword001', item: 'srd52:item/longsword', quantity: 1 }).status).toBe('pending');
    expect(mine(s, 'gainCoins', { coins: { gp: 100 } }).status).toBe('pending');
    s.dm('setPermissions', { category: 'acquire', scope: 'mine', value: 'yes' });
    expect(mine(s, 'addItem', { id: 'itm_sword002', item: 'srd52:item/longsword', quantity: 1 }).status).toBe('accepted');
  });
});

describe('coins', () => {
  it('coins are gained and spent, never below what the character has', () => {
    const s = withHero();
    s.dm('gainCoins', { character: HERO, coins: { gp: 10, sp: 5 } });
    expect(hero(s).coins).toEqual({ cp: 0, sp: 5, ep: 0, gp: 10, pp: 0 });
    expect(mine(s, 'spendCoins', { coins: { gp: 11 } }).reasons).toEqual([{ code: 'notEnoughCoins' }]);
    mine(s, 'spendCoins', { coins: { gp: 4 } });
    expect(hero(s).coins.gp).toBe(6);
  });

  it("another player's coins wait for approval", () => {
    const s = withHero();
    expect(s.send(bob, 'gainCoins', { character: HERO, coins: { gp: 1 } }).status).toBe('pending');
  });
});

describe('on the phone and in the history', () => {
  it("a player's equip is predicted as the table records it", () => {
    const s = given('srd52:item/leather-armor', 'itm_leather1');
    const args = { character: HERO, instance: 'itm_leather1' };
    const predicted = predict(aliceView(s), { type: 'equip', v: 1, args }, handlers, rules);
    expect(predicted.kind).toBe('applied');
    const fact = s.send(alice, 'equip', args);
    if (predicted.kind === 'applied') expect(fact).toMatchObject({ status: 'accepted', effects: predicted.effects });
  });

  it('undoing a removal brings the item back', () => {
    const s = given('srd52:item/dagger', 'itm_dagger01', 2);
    const removed = mine(s, 'removeItem', { instance: 'itm_dagger01', quantity: 2 });
    expect(s.dm('undo', { command: commandKey(removed.command as Command) }).status).toBe('accepted');
    expect(hero(s).inventory['itm_dagger01']?.quantity).toBe(2);
  });
});
