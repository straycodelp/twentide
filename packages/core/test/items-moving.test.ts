// Items in motion: given, kept in the party's stash, with charges that stay with them and dice that give them back, and
// shown as something else until identified.
import { describe, expect, it } from 'vitest';
import {
  commandKey, createHandlers, createRulesCheck, createSheetDeriver, historyEntry, migrateState, packUses, predict, seenState, sheetOf, srdEngine, usesLeft, view,
  type Command, type Fact, type PlayerView,
} from '../src/index.ts';
import { parseAnyPack } from '../src/packs/index.ts';
import { readFileSync } from 'node:fs';
import { alice, ALICE, aliceView, bob, BOB, campaign, create, HERO, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const WAND = 'ex:item/wand-of-sparks';
const BELL = 'ex:item/silver-bell';
const TWIN = 'ex:item/moon-charm';
const RING = 'srd52:item/ring-of-protection';
const DAGGER = 'srd52:item/dagger';

const extra = {
  format: 2, kind: 'pack', id: 'ex', title: { en: 'Ex' }, version: '1.0.0', licence: 'private', visibility: 'players', languages: ['en'],
  entries: {
    [WAND]: { kind: 'item', text: { en: { name: 'Wand of Sparks' } }, data: {}, effects: [{ type: 'uses', term: 7, recharge: 'long', regains: '1d6+1' }] },
    [BELL]: { kind: 'item', text: { en: { name: 'Silver Bell' } }, data: {}, effects: [{ type: 'uses', term: 3, recharge: 'long' }] },
    [TWIN]: { kind: 'item', text: { en: { name: 'Moon Charm' } }, data: { attunement: true }, effects: [{ type: 'uses', term: 2, recharge: 'short' }] },
  },
};
const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as unknown;
const packs = srdEngine.loadPacks([srd, extra]);
const handlers = createHandlers(srdEngine, packs, new Set(['srd52', 'ex']));
const rules = createRulesCheck(srdEngine, packs);

/** Vex, played by Alice, and Bram, played by Bob. */
function party(): Session {
  const s = campaign(handlers, rules);
  s.dm('createCharacter', create());
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  s.dm('createCharacter', create({ id: ALLY, name: 'Bram' }));
  s.dm('assignCharacter', { character: ALLY, person: BOB });
  return s;
}
const of = (s: Session, id = HERO) => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no ${id}`);
  return c;
};
const ok = (fact: Fact): Fact => {
  if (fact.status !== 'accepted') throw new Error(`${fact.command?.type}: ${fact.status} ${JSON.stringify(fact.reasons)}`);
  return fact;
};
const undo = (s: Session, fact: Fact): Fact => s.dm('undo', { command: commandKey(fact.command as Command) });
const add = (s: Session, item: string, id: string, more: Record<string, unknown> = {}): Fact => ok(s.dm('addItem', { character: HERO, id, item, quantity: 1, ...more }));
const left = (s: Session, entry: string, id = HERO): number | null => {
  const sheet = sheetOf(srdEngine, packs, of(s, id));
  const counter = sheet?.resources.find((r) => r.id === `uses:${entry}`);
  return counter ? usesLeft(of(s, id), counter) : null;
};
const spend = (s: Session, entry: string, amount: number): Fact => ok(s.send(alice, 'useResource', { character: HERO, resource: `uses:${entry}`, amount }));
const give = (s: Session, args: Record<string, unknown> = {}): Fact => s.dm('giveItem', { from: HERO, to: ALLY, instance: 'itm_first001', id: 'itm_given001', quantity: 1, ...args });

describe('giving an item', () => {
  it('moves the whole of it, no longer worn or attuned, and one undo brings it back as it was', () => {
    const s = party();
    add(s, RING, 'itm_first001');
    ok(s.send(alice, 'equip', { character: HERO, instance: 'itm_first001' }));
    ok(s.send(alice, 'attune', { character: HERO, instance: 'itm_first001' }));
    const before = s.state.characters;
    const fact = ok(give(s));
    expect(of(s).inventory).toEqual({});
    expect(of(s, ALLY).inventory['itm_given001']).toMatchObject({ entry: RING, quantity: 1, equipped: false, attuned: false });
    ok(undo(s, fact));
    expect(s.state.characters).toEqual(before);
  });

  it('gives a part, and refuses more than there is, an id in use, a missing holder and oneself', () => {
    const s = party();
    add(s, DAGGER, 'itm_first001', { quantity: 3 });
    ok(give(s, { quantity: 2 }));
    expect(of(s).inventory['itm_first001']?.quantity).toBe(1);
    expect(of(s, ALLY).inventory['itm_given001']?.quantity).toBe(2);
    expect(give(s, { id: 'itm_given002', quantity: 2 }).reasons).toEqual([{ code: 'notEnough' }]);
    expect(give(s).reasons).toEqual([{ code: 'exists' }]);
    expect(give(s, { to: 'chr_nobody01', id: 'itm_given002' }).reasons).toEqual([{ code: 'noCharacter' }]);
    expect(give(s, { to: HERO, id: 'itm_given002' }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(give(s, { instance: 'itm_nothing1', id: 'itm_given002' }).reasons).toEqual([{ code: 'noItem' }]);
  });

  it("a player's gift to another's character applies at once; taking from it, or taking a gift back, waits for the DM", () => {
    const s = party();
    add(s, DAGGER, 'itm_first001');
    ok(s.dm('gainCoins', { character: HERO, coins: { gp: 10 } }));
    const args = { from: HERO, to: ALLY, instance: 'itm_first001', id: 'itm_given001', quantity: 1 };
    expect(s.send(bob, 'giveItem', args)).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(s.send(bob, 'moveCoins', { from: HERO, to: ALLY, coins: { gp: 1 } })).toMatchObject({ status: 'pending' });
    const gift = ok(s.send(alice, 'giveItem', args));
    ok(s.send(alice, 'moveCoins', { from: HERO, to: ALLY, coins: { gp: 4 } }));
    expect(of(s, ALLY)).toMatchObject({ inventory: { itm_given001: { entry: DAGGER } }, coins: { gp: 4 } });
    expect(s.send(alice, 'undo', { command: commandKey(gift.command as Command) })).toMatchObject({ status: 'pending' });
  });

  it('a gift to a character nobody plays, or one put away, is still the DM\'s to allow', () => {
    const s = party();
    add(s, DAGGER, 'itm_first001');
    s.dm('assignCharacter', { character: ALLY, person: null });
    const gift = (id: string) => s.send(alice, 'giveItem', { from: HERO, to: ALLY, instance: 'itm_first001', id, quantity: 1 }).status;
    expect(gift('itm_given001')).not.toBe('accepted');
    s.dm('assignCharacter', { character: ALLY, person: BOB });
    ok(s.dm('archiveCharacter', { character: ALLY }));
    expect(gift('itm_given002')).not.toBe('accepted');
  });
});

describe('charges', () => {
  it('are counted on the item, so they go with it', () => {
    const s = party();
    add(s, BELL, 'itm_first001');
    ok(s.send(alice, 'equip', { character: HERO, instance: 'itm_first001' }));
    spend(s, BELL, 2);
    expect(of(s).inventory['itm_first001']?.used).toBe(2);
    expect(of(s).resources).toEqual({});
    ok(give(s));
    ok(s.send(bob, 'equip', { character: ALLY, instance: 'itm_given001' }));
    expect(left(s, BELL, ALLY)).toBe(1);
    expect(left(s, BELL)).toBeNull();
  });

  it('of a second copy come once the first has none left', () => {
    const s = party();
    for (const id of ['itm_first001', 'itm_second01']) {
      add(s, BELL, id);
      ok(s.send(alice, 'equip', { character: HERO, instance: id }));
    }
    expect(left(s, BELL)).toBe(3);
    spend(s, BELL, 3);
    expect(left(s, BELL)).toBe(3);
    spend(s, BELL, 1);
    expect([of(s).inventory['itm_first001']?.used, of(s).inventory['itm_second01']?.used]).toEqual([3, 1]);
  });

  it('stay with those kept when a part is given', () => {
    const s = party();
    add(s, BELL, 'itm_first001', { quantity: 2 });
    ok(s.send(alice, 'equip', { character: HERO, instance: 'itm_first001' }));
    spend(s, BELL, 2);
    ok(give(s));
    expect([of(s).inventory['itm_first001']?.used, of(s, ALLY).inventory['itm_given001']?.used]).toEqual([2, 0]);
  });

  it('are corrected and undone within the maximum', () => {
    const s = party();
    add(s, BELL, 'itm_first001');
    ok(s.dm('equip', { character: HERO, instance: 'itm_first001' }));
    ok(s.dm('correct', { character: HERO, field: 'resourceUsed', resource: `uses:${BELL}`, from: 0, to: 3 }));
    expect(left(s, BELL)).toBe(0);
    expect(s.dm('correct', { character: HERO, field: 'resourceUsed', resource: `uses:${BELL}`, from: 3, to: 4 }).reasons).toMatchObject([{ code: 'outOfRange' }]);
    const back = ok(s.dm('restoreResource', { character: HERO, resource: `uses:${BELL}`, amount: 2 }));
    spend(s, BELL, 1);
    expect(undo(s, back)).toMatchObject({ status: 'accepted', reasons: [{ code: 'capped' }] });
    expect(left(s, BELL)).toBe(0);
  });
});

describe('charges a rest gives back', () => {
  const spent = (item: string, amount: number, attuned = false): Session => {
    const s = party();
    add(s, item, 'itm_first001');
    ok(s.dm('equip', { character: HERO, instance: 'itm_first001' }));
    if (attuned) ok(s.dm('attune', { character: HERO, instance: 'itm_first001' }));
    spend(s, item, amount);
    return s;
  };
  const used = (s: Session): number | undefined => of(s).inventory['itm_first001']?.used;

  it('a long rest rolls the dice at the table, never past full', () => {
    const s = spent(WAND, 7);
    const fact = ok(s.dm('longRest', { character: HERO }));
    const rolled = fact.rolls?.[0]?.results[0] ?? 0;
    expect(fact.rolls).toEqual([{ expr: '1d6+1', results: [rolled], source: 'table' }]);
    expect(used(s)).toBe(7 - (rolled + 1));
    const one = spent(WAND, 1);
    ok(one.dm('longRest', { character: HERO }));
    expect(used(one)).toBe(0);
  });

  it('takes what was rolled by hand, when the dice can give it', () => {
    const s = spent(WAND, 7);
    for (const n of [1, 8]) expect(s.dm('longRest', { character: HERO, regained: { itm_first001: n } }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('longRest', { character: HERO, regained: { itm_nothing1: 3 } }).reasons).toEqual([{ code: 'noItem' }]);
    const fact = ok(s.dm('longRest', { character: HERO, regained: { itm_first001: 3 } }));
    expect(fact.rolls).toBeUndefined();
    expect(used(s)).toBe(4);
    ok(undo(s, fact));
    expect(used(s)).toBe(7);
  });

  it('rolls nothing for an item that is full, and counts one that is only carried', () => {
    const full = party();
    add(full, WAND, 'itm_first001');
    expect(ok(full.dm('longRest', { character: HERO })).rolls).toBeUndefined();
    const s = spent(BELL, 3);
    ok(s.dm('unequip', { character: HERO, instance: 'itm_first001' }));
    ok(s.dm('shortRest', { character: HERO }));
    expect(used(s)).toBe(3);
    ok(s.dm('longRest', { character: HERO }));
    expect(used(s)).toBe(0);
  });

  it('a short rest gives back what comes back on one', () => {
    const s = spent(TWIN, 2, true);
    ok(s.dm('shortRest', { character: HERO }));
    expect(used(s)).toBe(0);
  });

  it('the dice are for an item that a long rest gives charges back to', () => {
    const with_ = (id: string, effect: object, data: object = {}) => ({ ...extra, entries: { [id]: { kind: id.slice(3, id.indexOf('/')), text: { en: { name: 'X' } }, data, effects: [{ type: 'uses', term: 3, ...effect }] } } });
    expect(() => parseAnyPack(with_(WAND, { recharge: 'long', regains: '1d3' }))).not.toThrow();
    expect(() => parseAnyPack(with_(WAND, { recharge: 'short', regains: '1d3' }))).toThrow(/regains/);
    expect(() => parseAnyPack(with_(WAND, { recharge: 'long', regains: 'some' }))).toThrow(/dice/);
    expect(() => parseAnyPack(with_('ex:feat/x', { recharge: 'long', regains: '1d3' }, { category: 'origin' }))).toThrow(/regains/);
  });
});

describe("the party's stash", () => {
  const loot = (): Session => {
    const s = party();
    ok(s.dm('addItem', { stash: true, id: 'itm_loot0001', item: DAGGER, quantity: 3 }));
    ok(s.dm('gainCoins', { stash: true, coins: { gp: 50 } }));
    return s;
  };

  it('is seen by every player, and any of them takes from it and puts in it without asking', () => {
    const s = loot();
    expect(aliceView(s).stash).toMatchObject({ inventory: { itm_loot0001: { entry: DAGGER, quantity: 3 } }, coins: { gp: 50 } });
    ok(s.send(alice, 'giveItem', { from: 'stash', to: HERO, instance: 'itm_loot0001', id: 'itm_taken001', quantity: 1 }));
    ok(s.send(alice, 'moveCoins', { from: 'stash', to: HERO, coins: { gp: 20 } }));
    expect(s.state.stash).toMatchObject({ inventory: { itm_loot0001: { quantity: 2 } }, coins: { gp: 30 } });
    expect(of(s)).toMatchObject({ inventory: { itm_taken001: { entry: DAGGER, quantity: 1 } }, coins: { gp: 20 } });
    ok(s.send(alice, 'giveItem', { from: HERO, to: 'stash', instance: 'itm_taken001', id: 'itm_back0001', quantity: 1 }));
    expect(s.state.stash.inventory['itm_back0001']).toMatchObject({ quantity: 1 });
  });

  it("follows the player's own permissions: new loot asks, and so does taking when spending one's own does", () => {
    const s = loot();
    expect(s.send(alice, 'gainCoins', { stash: true, coins: { gp: 1 } })).toMatchObject({ status: 'pending' });
    ok(s.send(alice, 'giveItem', { from: 'stash', to: ALLY, instance: 'itm_loot0001', id: 'itm_taken001', quantity: 1 }));
    s.dm('setPermissions', { category: 'inventory', scope: 'mine', value: 'approval' });
    expect(s.send(alice, 'moveCoins', { from: 'stash', to: HERO, coins: { gp: 1 } })).toMatchObject({ status: 'pending' });
  });

  it('holds what was put in it: sold, thrown away, never more than there is', () => {
    const s = loot();
    ok(s.dm('spendCoins', { stash: true, coins: { gp: 10 } }));
    ok(s.dm('removeItem', { stash: true, instance: 'itm_loot0001', quantity: 1 }));
    ok(s.dm('gainItem', { stash: true, instance: 'itm_loot0001', quantity: 2 }));
    expect(s.state.stash).toMatchObject({ inventory: { itm_loot0001: { quantity: 4 } }, coins: { gp: 40 } });
    expect(s.dm('moveCoins', { from: 'stash', to: HERO, coins: { gp: 41 } }).reasons).toEqual([{ code: 'notEnoughCoins' }]);
    expect(s.dm('moveCoins', { from: 'stash', to: 'stash', coins: { gp: 1 } }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('addItem', { stash: true, character: HERO, id: 'itm_loot0002', item: DAGGER, quantity: 1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.dm('addItem', { id: 'itm_loot0002', item: DAGGER, quantity: 1 }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('keeps the pack of its items in the campaign', () => {
    const s = party();
    ok(s.dm('addItem', { stash: true, id: 'itm_loot0001', item: BELL, quantity: 1 }));
    expect(packUses(s.state, 'ex')).toEqual([{ kind: 'stash', name: '', ids: [BELL] }]);
  });

  it('what goes in and out of it is told to the party, without the item', () => {
    const s = loot();
    const fact = ok(s.dm('giveItem', { from: 'stash', to: HERO, instance: 'itm_loot0001', id: 'itm_taken001', quantity: 1 }));
    const bobs = historyEntry(s.state, fact, { person: BOB, isDm: false, session: 'open' }, { categoryOf: (type) => handlers[type]?.category });
    expect(bobs?.summary).toEqual({ character: HERO, stash: 1 });
  });

  it('a player taking from it is shown at once', () => {
    const s = loot();
    const args = { from: 'stash', to: HERO, instance: 'itm_loot0001', id: 'itm_taken001', quantity: 3 };
    const predicted = predict(aliceView(s), { type: 'giveItem', v: 1, args }, handlers, rules);
    expect(predicted).toEqual({ kind: 'applied', effects: ok(s.send(alice, 'giveItem', args)).effects });
  });
});

describe('an item not identified', () => {
  const disguised = (): Session => {
    const s = party();
    add(s, RING, 'itm_first001', { shownAs: DAGGER });
    return s;
  };

  it('is added as something else by the DM alone', () => {
    const s = party();
    expect(s.send(alice, 'addItem', { character: HERO, id: 'itm_first001', item: RING, shownAs: DAGGER, quantity: 1 }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.dm('addItem', { character: HERO, id: 'itm_first001', item: RING, shownAs: 'srd52:spell/fireball', quantity: 1 }).reasons).toEqual([{ code: 'unknownContent' }]);
    add(s, RING, 'itm_first001', { shownAs: DAGGER });
    expect(of(s).inventory['itm_first001']).toMatchObject({ entry: RING, shownAs: DAGGER });
  });

  it('looks the same to its owner and in the stash, spent charges included', () => {
    const s = party();
    add(s, BELL, 'itm_first001', { shownAs: DAGGER });
    ok(s.dm('equip', { character: HERO, instance: 'itm_first001' }));
    ok(s.dm('useResource', { character: HERO, resource: `uses:${BELL}`, amount: 1 }));
    const plain = { entry: DAGGER, shownAs: null, quantity: 1, charges: 0, used: 0, equipped: true, attuned: false };
    expect((aliceView(s).characters[HERO] as { inventory: object }).inventory).toEqual({ itm_first001: plain });
    ok(give(s, { to: 'stash' }));
    expect(aliceView(s).stash.inventory).toEqual({ itm_given001: { ...plain, equipped: false } });
    expect(JSON.stringify(aliceView(s))).not.toContain(BELL);
  });

  it("does not show in the numbers the others see, while the DM's sheet counts it", () => {
    const s = disguised();
    for (const type of ['equip', 'attune']) ok(s.dm(type, { character: HERO, instance: 'itm_first001' }));
    const derive = createSheetDeriver(srdEngine, packs);
    const seen = derive(seenState(s.state));
    expect(derive(s.state)[HERO]?.armorClass).toBe(13);
    const bobs = view(s.state, { person: BOB, isDm: false, session: 'open' }, { at: null, time: 0, derived: seen, playerPacks: new Set(['srd52']) }) as PlayerView;
    expect(bobs.characters[HERO]).toMatchObject({ ac: 12 });
    expect(seenState(s.state).characters[HERO]).toBe(seenState(s.state).characters[HERO]);
    expect(seenState(s.state).characters[ALLY]).toBe(s.state.characters[ALLY]);
  });

  it('no command of a player tells it apart from a plain one', () => {
    const s = disguised();
    add(s, DAGGER, 'itm_plain001');
    for (const type of ['identifyItem', 'attune', 'equip', 'unattune']) {
      const [hidden, plain] = ['itm_first001', 'itm_plain001'].map((instance) => s.send(alice, type, { character: HERO, instance }));
      expect([hidden?.status, hidden?.reasons], type).toEqual([plain?.status, plain?.reasons]);
    }
  });

  it('is identified by the DM, wherever it is, and an undo hides it again', () => {
    const s = disguised();
    const fact = ok(s.dm('identifyItem', { character: HERO, instance: 'itm_first001' }));
    expect((aliceView(s).characters[HERO] as { inventory: object }).inventory).toMatchObject({ itm_first001: { entry: RING } });
    ok(undo(s, fact));
    expect(of(s).inventory['itm_first001']?.shownAs).toBe(DAGGER);
    ok(give(s, { to: 'stash' }));
    ok(s.dm('identifyItem', { stash: true, instance: 'itm_given001' }));
    expect(s.state.stash.inventory['itm_given001']).toMatchObject({ entry: RING, shownAs: null });
  });
});

describe('a campaign of format 5', () => {
  it('gains an empty stash, and the charges spent move from the character to the item', () => {
    const s = party();
    const item = (entry: string, equipped: boolean) => ({ entry, shownAs: null, quantity: 1, charges: 0, equipped, attuned: false });
    const c = {
      ...of(s),
      inventory: { itm_a: item(BELL, false), itm_b: item(BELL, true), itm_c: item(DAGGER, false) },
      resources: { [`uses:${BELL}`]: { used: 2 }, [`uses:${WAND}`]: { used: 1 }, 'focus:monk': { used: 1 }, [`uses:${TWIN}`]: { used: 0, held: 2 } },
    };
    const { stash: _stash, ...rest } = s.state;
    const now = migrateState({ ...rest, characters: { [HERO]: c } } as never, 5);
    expect(now.stash).toEqual({ inventory: {}, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
    expect(Object.values(now.characters[HERO]?.inventory ?? {}).map((i) => i.used)).toEqual([0, 2, 0]);
    expect(now.characters[HERO]?.resources).toEqual({ 'focus:monk': { used: 1 }, [`uses:${TWIN}`]: { used: 0, held: 2 } });
  });
});
