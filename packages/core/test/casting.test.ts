// Casting paid with a counter shared by several spells, casting with Metamagic, and the save for concentration.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commandKey, concentrationDc, createHandlers, createRulesCheck, srdEngine, predict, sheetOf, type Command, type Fact } from '../src/index.ts';
import { alice, ALICE, aliceView, bob, BOB, campaign, create, HERO, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const SORCERER = 'srd52:class/sorcerer';
const spell = (slug: string) => `srd52:spell/${slug}`;
const meta = (slug: string) => `srd52:feature/metamagic-${slug}-spell`;
const trait = (slug: string) => `table:trait/${slug}`;
const ORBIT = `uses:${trait('orbit')}`;

const entry = (kind: string, effects: readonly unknown[], data: Record<string, unknown> = {}) => ({ kind, text: { en: { name: 'Test' } }, data, rules: { effects } });
const traits = ['orbit', 'surge', 'echo', 'plain', 'gift', 'gleam', 'breeze'];
const entries = {
  'table:species/comet': entry('species', traits.map((s) => ({ type: 'trait', id: trait(s) })), { size: 'medium', speed: 30 }),
  // One counter, two spells.
  [trait('orbit')]: entry('trait', [{ type: 'uses', term: 2, recharge: 'long' }], { casts: [spell('bless'), spell('guiding-bolt')] }),
  // Used with a spell: paid with a use of the same counter, with its own use, or nothing at all.
  [trait('surge')]: entry('trait', [{ type: 'spends', entry: trait('orbit'), cost: 1 }], { withSpell: true }),
  [trait('echo')]: entry('trait', [], { withSpell: true }),
  [trait('plain')]: entry('trait', [{ type: 'uses', term: 1, recharge: 'long' }]),
  // A spell on no list of the class, cast once between rests.
  [trait('gift')]: entry('trait', [{ type: 'grantSpell', spell: spell('shield-of-faith'), free: true }]),
  // Always prepared, cast with the character's slots.
  [trait('gleam')]: entry('trait', [{ type: 'grantSpell', spell: spell('command') }]),
  // Cast without a slot as often as wanted.
  [trait('breeze')]: entry('trait', [{ type: 'grantSpell', spell: spell('mage-armor'), atWill: true }]),
};

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.15.twentide.json', import.meta.url), 'utf8'));
const packWith = (over: Record<string, unknown> = {}) => ({
  kind: 'pack', format: 1, id: 'table', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '1.0.0' }], entries: { ...entries, ...over },
});
const packs = srdEngine.loadPacks([srd, packWith()]);
const handlers = createHandlers(srdEngine, packs);
const rules = createRulesCheck(srdEngine, packs);

/** Alice's level 3 sorcerer, with Quickened and Subtle Spell, and Bob's fighter. */
function table(): Session {
  const s = campaign(handlers, rules);
  s.dm('createCharacter', create({ species: 'table:species/comet', class: SORCERER }));
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  for (let at = 2; at <= 3; at++) s.dm('gainLevel', { character: HERO, class: SORCERER });
  s.dm('chooseFeature', { character: HERO, key: 'srd52:feature/sorcerer-metamagic/option', value: [meta('quickened'), meta('subtle')] });
  s.dm('prepareSpells', { character: HERO, class: SORCERER, add: [spell('magic-missile')], remove: [] });
  s.dm('createCharacter', create({ id: ALLY, name: 'Sef', class: 'srd52:class/fighter' }));
  s.dm('assignCharacter', { character: ALLY, person: BOB });
  return s;
}

const hero = (s: Session, id = HERO) => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no ${id}`);
  return c;
};
const sheet = (s: Session) => {
  const derived = sheetOf(srdEngine, packs, hero(s));
  if (!derived) throw new Error('no sheet');
  return derived;
};
const key = (fact: Fact): string => commandKey(fact.command as Command);
const used = (s: Session, resource: string): number => hero(s).resources[resource]?.used ?? 0;
const points = (s: Session) => {
  const pool = sheet(s).resources.find((r) => r.kind === 'sorceryPoints');
  if (!pool) throw new Error('no sorcery points');
  return pool;
};
const accepted = { status: 'accepted' };

const missile = (over: Record<string, unknown> = {}) => ({
  character: HERO, class: SORCERER, spell: spell('magic-missile'), pay: { slot: 1 }, concentration: null, effect: null, coins: null, combat: null, ...over,
});
const beside = (...features: string[]) => ({ with: features.map((feature) => ({ feature, pay: true })) });
const bless = (over: Record<string, unknown> = {}) => missile({
  class: null, spell: spell('bless'), pay: { use: ORBIT }, concentration: 'con_bless001',
  effect: { targets: { [HERO]: 'eff_bless001', [ALLY]: 'eff_bless002' }, duration: { rounds: 10, at: 'start' }, lasts: 'removed' }, ...over,
});
const cast = (s: Session, args: Record<string, unknown>): Fact => s.send(alice, 'castSpell', args);

describe('a counter that casts several spells', () => {
  it('is on the sheet with its spells, and pays for any of them', () => {
    const s = table();
    expect(sheet(s).resources.find((r) => r.id === ORBIT)).toMatchObject({ max: 2, casts: [spell('bless'), spell('guiding-bolt')] });
    expect(cast(s, bless())).toMatchObject(accepted);
    expect(cast(s, missile({ class: null, spell: spell('guiding-bolt'), pay: { use: ORBIT } }))).toMatchObject(accepted);
    expect(used(s, ORBIT)).toBe(2);
    expect(hero(s).slots.used).toEqual({});
    expect(cast(s, bless({ concentration: 'con_bless002', effect: null })).reasons).toEqual([{ code: 'noUse' }]);
  });

  it('casts no other spell, and the effect is at the level of the spell', () => {
    const s = table();
    expect(cast(s, missile({ pay: { use: ORBIT } })).reasons).toEqual([{ code: 'noUse' }]);
    cast(s, bless());
    expect(hero(s, ALLY).effects['eff_bless002']).toMatchObject({ source: { level: 1 } });
  });
});

describe('a spell a species gives', () => {
  it('puts its effect without asking the DM', () => {
    const s = table();
    const free = sheet(s).resources.find((r) => r.spell === spell('shield-of-faith'));
    expect(cast(s, bless({ spell: spell('shield-of-faith'), pay: { use: free?.id } }))).toMatchObject(accepted);
    expect(hero(s, ALLY).effects['eff_bless002']).toBeDefined();
  });
});

describe('a spell given outside the classes', () => {
  const given = (slug: string, pay: unknown) => missile({ class: null, spell: spell(slug), pay });

  it('is ready, and a slot casts it without asking the DM', () => {
    const s = table();
    expect(cast(s, given('command', { slot: 1 }))).toMatchObject(accepted);
    expect(hero(s).slots.used).toEqual({ 1: 1 });
    expect(cast(s, given('command', null)).reasons).toEqual([{ code: 'invalidArgs' }]);
  });

  it('given at will costs nothing', () => {
    const s = table();
    expect(sheet(s).grantedSpells.find((g) => g.spell === spell('mage-armor'))).toMatchObject({ atWill: true });
    expect(cast(s, given('mage-armor', null))).toMatchObject(accepted);
    expect(hero(s).slots.used).toEqual({});
  });

  it('that nothing gives still waits for the DM', () => {
    expect(cast(table(), given('charm-person', { slot: 1 }))).toMatchObject({ status: 'pending', exceptions: ['spellNotReady'] });
  });
});

describe('a casting with Metamagic', () => {
  it('spends the slot and the points in one fact, and one undo gives both back', () => {
    const s = table();
    const fact = cast(s, missile(beside(meta('quickened'))));
    expect(fact).toMatchObject(accepted);
    expect([hero(s).slots.used, used(s, points(s).id)]).toEqual([{ 1: 1 }, 2]);
    expect(s.send(alice, 'undo', { command: key(fact) })).toMatchObject(accepted);
    expect([hero(s).slots.used, used(s, points(s).id)]).toEqual([{ 1: 0 }, 0]);
  });

  it('takes the costs of two options together, and all or nothing', () => {
    const s = table();
    expect(points(s).max).toBe(3);
    expect(cast(s, missile(beside(meta('quickened'), meta('subtle'))))).toMatchObject(accepted);
    expect(used(s, points(s).id)).toBe(3);
    const short = table();
    short.send(alice, 'useResource', { character: HERO, resource: points(short).id, amount: 1 });
    expect(cast(short, missile(beside(meta('quickened'), meta('subtle')))).reasons).toEqual([{ code: 'noUsesLeft', params: { left: 2 } }]);
    expect([hero(short).slots.used, used(short, points(short).id)]).toEqual([{}, 1]);
  });

  it('takes the use that casts the spell and one more of the same counter together', () => {
    const s = table();
    expect(cast(s, bless(beside(trait('surge'))))).toMatchObject(accepted);
    expect(used(s, ORBIT)).toBe(2);
    const last = table();
    last.send(alice, 'useResource', { character: HERO, resource: ORBIT, amount: 1 });
    expect(cast(last, bless(beside(trait('surge')))).reasons).toEqual([{ code: 'noUsesLeft', params: { left: 1 } }]);
  });

  it('not paid waits for the DM, unless it costs nothing', () => {
    const s = table();
    const unpaid = (feature: string) => missile({ with: [{ feature, pay: false }] });
    expect(cast(s, unpaid(meta('subtle')))).toMatchObject({ status: 'pending', exceptions: ['featureNotPaid'] });
    expect(cast(s, unpaid(trait('echo')))).toMatchObject(accepted);
    expect(s.dm('castSpell', unpaid(meta('subtle')))).toMatchObject({ status: 'accepted', exceptions: ['featureNotPaid'] });
    expect(used(s, points(s).id)).toBe(0);
  });

  it('can be used alone, after the dice are rolled', () => {
    const s = table();
    expect(s.send(alice, 'useFeature', { character: HERO, feature: meta('subtle'), option: null, effect: null, pay: true, keep: false, combat: null })).toMatchObject(accepted);
    expect(used(s, points(s).id)).toBe(1);
  });

  it('refuses a feature the character lacks, one not used with a spell, and the same one twice', () => {
    const s = table();
    const refused = (...features: string[]) => cast(s, missile(beside(...features))).reasons;
    expect(refused(meta('twinned'))).toEqual([{ code: 'noFeature' }]);
    expect(refused(trait('plain'))).toEqual([{ code: 'notWithSpell' }]);
    expect(refused(meta('subtle'), meta('subtle'))).toEqual([{ code: 'invalidArgs' }]);
  });

  it('is predicted as the table applies it', () => {
    const s = table();
    const args = missile(beside(meta('quickened')));
    expect(predict(aliceView(s), { type: 'castSpell', v: 1, args }, handlers, rules)).toEqual({ kind: 'applied', effects: cast(s, args).effects });
  });
});

describe('the save for concentration', () => {
  const save = (s: Session, over: Record<string, unknown> = {}, by = alice): Fact => s.send(by, 'concentrationSave', { character: HERO, dc: 10, ...over });
  /** A sorcerer concentrating, and the number on the d20 that just makes a DC of 10. */
  const concentrating = () => {
    const s = table();
    cast(s, bless());
    return { s, needed: 10 - sheet(s).saves.con.bonus };
  };

  it('has a DC of half the damage, from 10 to 30', () => {
    expect([1, 21, 22, 45, 200].map(concentrationDc)).toEqual([10, 10, 11, 22, 30]);
  });

  it('made, changes nothing; failed, ends the concentration and what it held on everyone', () => {
    const { s, needed } = concentrating();
    expect(save(s, { roll: needed })).toMatchObject({ status: 'accepted', effects: [] });
    expect(hero(s).concentration).not.toBeNull();
    const lost = save(s, { roll: needed - 1 });
    expect(lost).toMatchObject(accepted);
    expect([hero(s).concentration, hero(s).effects, hero(s, ALLY).effects]).toEqual([null, {}, {}]);
    s.send(alice, 'undo', { command: key(lost) });
    expect(hero(s).concentration?.id).toBe('con_bless001');
    expect(Object.keys(hero(s, ALLY).effects)).toEqual(['eff_bless002']);
  });

  it('counts the bonus, and the exhaustion by itself', () => {
    const { s, needed } = concentrating();
    save(s, { roll: needed - 3, bonus: 3 });
    expect(hero(s).concentration).not.toBeNull();
    s.dm('setExhaustion', { character: HERO, level: 1 });
    save(s, { roll: needed + 1 });
    expect(hero(s).concentration).toBeNull();
  });

  it('is rolled by the table, with two dice and the higher kept for an advantage', () => {
    const { s } = concentrating();
    expect(save(s, { dc: 1 }).rolls).toEqual([{ expr: '1d20', results: [expect.any(Number)], source: 'table' }]);
    const twice = save(s, { advantage: true });
    expect(twice.rolls).toEqual([{ expr: '2d20kh1', results: [expect.any(Number), expect.any(Number)], source: 'table' }]);
    const best = Math.max(...(twice.rolls?.[0]?.results ?? []));
    expect(hero(s).concentration !== null).toBe(best + sheet(s).saves.con.bonus >= 10);
  });

  it('is not needed at 0 hit points: the damage ends the concentration, and one undo gives everything back', () => {
    const { s } = concentrating();
    const { max } = sheet(s).hitPoints;
    s.send(alice, 'setTempHp', { character: HERO, amount: 5 });
    s.send(alice, 'applyDamage', { character: HERO, amount: max + 4 });
    expect(hero(s).concentration).not.toBeNull();
    const fall = s.send(alice, 'applyDamage', { character: HERO, amount: 1 });
    expect(fall).toMatchObject(accepted);
    expect([hero(s).concentration, hero(s).effects, hero(s, ALLY).effects]).toEqual([null, {}, {}]);
    expect(s.send(alice, 'undo', { command: key(fall) })).toMatchObject(accepted);
    expect([hero(s).concentration?.id, hero(s).hp.damage]).toEqual(['con_bless001', max - 1]);
    expect(Object.keys(hero(s, ALLY).effects)).toEqual(['eff_bless002']);
  });

  it.each(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'])('%s ends the concentration, and one undo gives it back', (condition) => {
    const { s } = concentrating();
    const fact = s.send(alice, 'addCondition', { character: HERO, condition: `srd52:condition/${condition}` });
    expect(fact).toMatchObject(accepted);
    expect([hero(s).concentration, hero(s, ALLY).effects]).toEqual([null, {}]);
    s.send(alice, 'undo', { command: key(fact) });
    expect([hero(s).conditions, hero(s).concentration?.id]).toEqual([{}, 'con_bless001']);
  });

  it('every other condition leaves it', () => {
    const { s } = concentrating();
    const others = [...packs.ids].filter((id) => id.startsWith('srd52:condition/') && !packs.incapacitates(id) && !id.endsWith('/exhaustion'));
    expect(others).toHaveLength(9);
    for (const condition of others) s.dm('addCondition', { character: HERO, condition });
    expect(hero(s).concentration).not.toBeNull();
  });

  it('is refused without concentration, and with both a typed roll and an advantage', () => {
    const { s } = concentrating();
    expect(save(s, { roll: 5, advantage: true }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(save(table()).reasons).toEqual([{ code: 'noConcentration' }]);
  });

  it("lost by another player's hand, waits for the DM", () => {
    const { s } = concentrating();
    expect(save(s, { roll: 1, dc: 30 }, bob)).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    expect(hero(s).concentration).not.toBeNull();
  });
});

describe('a pack whose casting data are malformed is refused', () => {
  const uses = [{ type: 'uses', term: 1, recharge: 'long' }];
  it('a spell no pack has, or an entry that is none, is skipped and listed', () => {
    const named = ['srd52:spell/nowhere', trait('echo'), spell('bless')];
    const loaded = srdEngine.loadPacks([srd, packWith({ [trait('plain')]: entry('trait', uses, { casts: named }) })]);
    const pack = trait('plain').slice(0, trait('plain').indexOf(':'));
    expect(loaded.skipped).toEqual(named.slice(0, 2).map((what) => ({ pack, entry: trait('plain'), problem: 'missing', what })));
  });

  it.each([
    ['spells without a counter', entry('trait', [], { casts: [spell('bless')] }), /gives uses/],
    ['an empty list', entry('trait', uses, { casts: [] }), /data\.casts/],
    ['a mark that is not true', entry('trait', [], { withSpell: 'yes' }), /withSpell/],
    ['modes used with a spell', entry('trait', [], { withSpell: true, modes: {} }), /no modes/],
  ])('%s', (_what, plain, message) => {
    expect(() => srdEngine.loadPacks([srd, packWith({ [trait('plain')]: plain })])).toThrow(message);
  });
});
