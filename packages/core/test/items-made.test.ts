// Items a feature makes: what they cost, and the rest of who made them that takes them away, wherever they are.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  characterFile, commandKey, createHandlers, createRulesCheck, historyEntry, predict, readCharacterFile, srdEngine, view,
  type Command, type Fact, type PlayerView,
} from '../src/index.ts';
import { addingProblems, parseAnyPack, parseContentPack } from '../src/packs/index.ts';
import { alice, ALICE, bob, BOB, campaign, create, HERO, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const BREWS = 'ex:trait/brews';
const SPARKS = 'ex:trait/sparks';
const TONIC = 'ex:item/tonic';
const VENOM = 'ex:item/venom';
const WAND = 'ex:item/wand';
const CLUB = 'srd52:item/club';
const DRUID = 'srd52:class/druid';

const entry = (kind: string, more: Record<string, unknown> = {}) => ({ kind, text: { en: { name: 'Test' } }, data: {}, ...more });
const packWith = (over: Record<string, unknown> = {}) => ({
  format: 2, kind: 'pack', id: 'ex', title: { en: 'Ex' }, version: '1.0.0', licence: 'private', visibility: 'players', languages: ['en'], requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'ex:species/brewer': entry('species', { data: { size: 'medium', speed: 30 }, effects: [BREWS, SPARKS].map((id) => ({ type: 'trait', id })) }),
    [BREWS]: entry('trait', { effects: [{ type: 'uses', term: 3, recharge: 'long' }], use: { makes: { items: [TONIC, VENOM, WAND], slot: 1 } } }),
    [SPARKS]: entry('trait', { use: { makes: { items: [VENOM], lasts: 'shortRest' } } }),
    [TONIC]: entry('item'),
    [VENOM]: entry('item'),
    [WAND]: entry('item', { effects: [{ type: 'uses', term: 7, recharge: 'long', regains: '1d6+1' }] }),
    ...over,
  },
});
const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as unknown;
const packs = srdEngine.loadPacks([srd, packWith()]);
const handlers = createHandlers(srdEngine, packs, new Set(['srd52', 'ex']));
const rules = createRulesCheck(srdEngine, packs);

/** Vex the brewer, a druid played by Alice, and Bram, played by Bob. */
function party(): Session {
  const s = campaign(handlers, rules);
  s.dm('createCharacter', create({ species: 'ex:species/brewer', class: DRUID }));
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
const request = (items: Record<string, { item: string, quantity: number }>, more: Record<string, unknown> = {}) => ({ character: HERO, feature: BREWS, items, pay: { use: true }, ...more });
const make = (s: Session, items: Record<string, { item: string, quantity: number }>, more: Record<string, unknown> = {}): Fact => s.send(alice, 'makeItems', request(items, more));
const two = { itm_tonic001: { item: TONIC, quantity: 2 } };
const one = { itm_venom001: { item: VENOM, quantity: 1 } };
const give = (s: Session, to: string, quantity = 1): Fact => ok(s.send(alice, 'giveItem', { from: HERO, to, instance: 'itm_tonic001', id: 'itm_given001', quantity }));
const used = (s: Session): number => of(s).resources[`uses:${BREWS}`]?.used ?? 0;
const viewOf = (s: Session, person: string): PlayerView =>
  view(s.state, { person, isDm: false, session: 'open' }, { at: null, time: 0, derived: {}, playerPacks: new Set(['srd52', 'ex']) }) as PlayerView;
const undo = (s: Session, by: typeof alice, fact: Fact): Fact => s.send(by, 'undo', { command: commandKey(fact.command as Command) });

describe('making items', () => {
  it('puts them in the inventory for a use each, and one undo takes everything back', () => {
    const s = party();
    const before = of(s).inventory;
    const fact = ok(make(s, { ...two, ...one }));
    expect(of(s).inventory).toEqual({
      itm_tonic001: { entry: TONIC, shownAs: null, quantity: 2, charges: 0, used: 0, equipped: false, attuned: false, lasts: { until: 'longRest', of: HERO } },
      itm_venom001: { entry: VENOM, shownAs: null, quantity: 1, charges: 0, used: 0, equipped: false, attuned: false, lasts: { until: 'longRest', of: HERO } },
    });
    expect(used(s)).toBe(3);
    ok(undo(s, alice, fact));
    expect(of(s).inventory).toEqual(before);
    expect(used(s)).toBe(0);
  });

  it('refuses more than the uses left, nothing at all, an item the feature does not make, an id in use and a feature not held', () => {
    const s = party();
    ok(make(s, two));
    expect(make(s, { itm_tonic002: { item: TONIC, quantity: 2 } }).reasons).toEqual([{ code: 'noUsesLeft', params: { left: 1 } }]);
    expect(make(s, {}).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(make(s, { itm_club0001: { item: CLUB, quantity: 1 } }).reasons).toEqual([{ code: 'notMade' }]);
    expect(make(s, { itm_tonic001: { item: TONIC, quantity: 1 } }).reasons).toEqual([{ code: 'exists' }]);
    expect(make(s, one, { feature: 'srd52:trait/darkvision-60' }).reasons).toEqual([{ code: 'noFeature' }]);
    expect(make(s, one, { feature: 'srd52:feature/druid-druidic' }).reasons).toEqual([{ code: 'nothingToMake' }]);
    expect(of(s).inventory).toHaveProperty('itm_tonic001.quantity', 2);
  });

  it('a slot makes one, from the level the feature asks, where it says so', () => {
    const s = party();
    ok(make(s, one, { pay: { slot: 1 } }));
    expect(of(s).slots.used).toEqual({ 1: 1 });
    expect(used(s)).toBe(0);
    expect(make(s, two, { pay: { slot: 1 } }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(make(s, { itm_venom002: { item: VENOM, quantity: 1 } }, { pay: { slot: 2 } }).reasons).toEqual([{ code: 'noSlot' }]);
    expect(make(s, { itm_venom002: { item: VENOM, quantity: 1 } }, { feature: SPARKS, pay: { slot: 1 } }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('without paying it waits for the DM, unless there is nothing to pay', () => {
    const s = party();
    expect(make(s, two, { pay: null })).toMatchObject({ status: 'pending', exceptions: ['featureNotPaid'] });
    ok(make(s, one, { feature: SPARKS, pay: null }));
  });

  it("is not for another player's character", () => {
    const s = party();
    expect(s.send(bob, 'makeItems', request(two)).status).not.toBe('accepted');
  });
});

describe('the rest that takes them away', () => {
  it('is a long one for what lasts until then, and either for what lasts until a short one', () => {
    const s = party();
    ok(make(s, two));
    ok(make(s, one, { feature: SPARKS }));
    ok(s.send(alice, 'shortRest', { character: HERO }));
    expect(Object.keys(of(s).inventory)).toEqual(['itm_tonic001']);
    ok(make(s, one, { feature: SPARKS }));
    ok(s.send(alice, 'longRest', { character: HERO }));
    expect(of(s).inventory).toEqual({});
    expect(used(s)).toBe(0);
  });

  it('is that of who made them, on whoever carries them and in the stash, and needs nobody', () => {
    const s = party();
    ok(make(s, { itm_tonic001: { item: TONIC, quantity: 3 } }));
    give(s, ALLY);
    ok(s.send(alice, 'giveItem', { from: HERO, to: 'stash', instance: 'itm_tonic001', id: 'itm_stash001', quantity: 1 }));
    ok(s.send(bob, 'longRest', { character: ALLY }));
    expect(of(s, ALLY).inventory).toHaveProperty('itm_given001.lasts', { until: 'longRest', of: HERO });
    const before = { characters: s.state.characters, stash: s.state.stash };
    const rest = ok(s.send(alice, 'longRest', { character: HERO }));
    expect([of(s).inventory, of(s, ALLY).inventory, s.state.stash.inventory]).toEqual([{}, {}, {}]);
    // Taken back by the player alone too: what returns to the ally follows from the rest.
    ok(undo(s, alice, rest));
    expect({ characters: s.state.characters, stash: s.state.stash }).toEqual(before);
  });

  it('gives no charges to what goes, and leaves alone what nobody made', () => {
    const s = party();
    ok(s.dm('addItem', { character: HERO, id: 'itm_club0001', item: CLUB, quantity: 1 }));
    ok(make(s, { itm_wand0001: { item: WAND, quantity: 1 } }));
    ok(s.send(alice, 'equip', { character: HERO, instance: 'itm_wand0001' }));
    ok(s.send(alice, 'useResource', { character: HERO, resource: `uses:${WAND}`, amount: 5 }));
    const before = of(s).inventory;
    const rest = ok(s.send(alice, 'longRest', { character: HERO }));
    expect(rest.rolls ?? []).toEqual([]);
    expect(Object.keys(of(s).inventory)).toEqual(['itm_club0001']);
    ok(undo(s, alice, rest));
    expect(of(s).inventory).toEqual(before);
  });

  it('is no event of who carried them', () => {
    const s = party();
    ok(make(s, two));
    give(s, ALLY);
    const rest = ok(s.send(alice, 'longRest', { character: HERO }));
    const seen = historyEntry(s.state, rest, { person: BOB, isDm: false, session: 'open' }, { categoryOf: (type) => handlers[type]?.category });
    expect(seen?.summary).toEqual({ character: HERO });
  });
});

describe('items made, elsewhere', () => {
  it('a phone shows them at once, made and taken away', () => {
    const s = party();
    expect(predict(viewOf(s, ALICE), { type: 'makeItems', v: 1, args: request(two) }, handlers, rules)).toMatchObject({ kind: 'applied' });
    ok(make(s, two));
    expect(viewOf(s, ALICE).characters[HERO]).toHaveProperty('inventory.itm_tonic001.lasts.until', 'longRest');
    expect(predict(viewOf(s, ALICE), { type: 'longRest', v: 1, args: { character: HERO } }, handlers, rules)).toMatchObject({ kind: 'applied' });
  });

  it('a character in a file has as its own what others made, and an import names it by its new id', () => {
    const s = party();
    ok(make(s, two));
    give(s, ALLY);
    const text = JSON.stringify(characterFile([of(s, ALLY)]));
    expect(text).not.toContain(HERO);
    const read = readCharacterFile(text);
    if (read.problem !== null) throw new Error(read.problem);
    ok(s.dm('importCharacter', { id: 'chr_copy0001', sv: read.sv, character: read.characters[0] }));
    expect(of(s, 'chr_copy0001').inventory['itm_given001']?.lasts).toEqual({ until: 'longRest', of: 'chr_copy0001' });
  });
});

describe('`makes` in a pack', () => {
  const trait = (use: unknown) => packWith({ [SPARKS]: entry('trait', { use }) });

  it('is for items alone, and for a feature with no modes', () => {
    expect(() => parseContentPack(trait({ makes: { items: [BREWS] } }))).toThrow(/item/);
    expect(() => parseContentPack(trait({ makes: { items: [] } }))).toThrow();
    expect(() => parseContentPack(trait({ makes: { items: [TONIC] }, modes: {} }))).toThrow(/makes/);
    expect(() => parseContentPack(trait({ makes: { items: [TONIC] }, withSpell: true }))).toThrow(/makes/);
  });

  it('is refused when it names an item no pack has, and skipped when the item goes later', () => {
    const lost = trait({ makes: { items: [TONIC, 'ex:item/nothing'] } });
    expect(addingProblems(parseContentPack(lost), [parseAnyPack(srd)])).toEqual([`${SPARKS}: nothing is called ex:item/nothing`]);
    const loaded = srdEngine.loadPacks([srd, lost]);
    expect(loaded.makes(SPARKS)).toEqual({ items: [TONIC], lasts: 'longRest', slot: null });
    expect(loaded.skipped).toMatchObject([{ pack: 'ex', entry: SPARKS, problem: 'missing', what: 'ex:item/nothing' }]);
  });
});
