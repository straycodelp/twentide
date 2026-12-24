// Using a feature and its modes over made-up entries.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_EFFECTS } from '../src/commands/active.ts';
import { commandKey, createHandlers, createRulesCheck, srdEngine, overrideKeys, predict, sheetOf, toRules, type Command, type Fact } from '../src/index.ts';
import { alice, ALICE, aliceView, bob, BOB, campaign, create, HERO, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const MONK = 'srd52:class/monk';
const FOCUS = 'focus:monk';
const trait = (slug: string) => `table:trait/${slug}`;
const option = (slug: string) => `table:option/${slug}`;
const FORMS = trait('forms');
const AURAS = trait('auras');
const MOODS = trait('moods');
const TWINS = trait('twins');
const MARKS = 'reserve:marks';
const auraUses = `uses:${AURAS}`;
const moodUses = `uses:${MOODS}`;

const entry = (kind: string, effects: readonly unknown[], data: Record<string, unknown> = {}, parent?: string) => ({
  kind, text: { en: { name: 'Test' } }, data, rules: { effects }, ...(parent !== undefined && { parent }),
});
const ac = (value: number) => ({ type: 'modifier', target: 'ac', value });
const TEN_ROUNDS = { rounds: 10, at: 'end' };

const entries = {
  'table:species/shaper': entry('species', ['forms', 'auras', 'moods', 'twins', 'sprint', 'idle'].map((s) => ({ type: 'trait', id: trait(s) })), { size: 'medium', speed: 30 }),
  'table:species/elder': entry('species', ['moods', 'mastery'].map((s) => ({ type: 'trait', id: trait(s) })), { size: 'medium', speed: 30 }),
  // Pays to start, changes freely, and fills a counter while a form is on.
  [FORMS]: entry('trait', [{ type: 'spends', pool: 'focus', cost: 2 }, { type: 'uses', reserve: 'marks', term: 3, recharge: 'long', pool: true }], {
    fills: 'play', livesWith: FORMS, modes: { pays: 'start', duration: TEN_ROUNDS },
  }),
  [option('stone')]: entry('option', [{ type: 'unarmoredDefense', base: 16, add: ['cha'], shield: true }], {}, FORMS),
  [option('scale')]: entry('option', [ac(1), { type: 'defense', kind: 'resistance', damage: 'fire' }], {}, FORMS),
  [option('wind')]: entry('option', [{ type: 'movement', mode: 'fly', feet: 60 }], {}, FORMS),
  // One is chosen freely after a rest; changing it takes a use.
  [AURAS]: entry('trait', [{ type: 'uses', term: 2, recharge: 'long' }], { modes: { pays: 'change', lasts: 'shortRest' } }),
  [option('shell')]: entry('option', [ac(1)], {}, AURAS),
  [option('thorn')]: entry('option', [], {}, AURAS),
  // Every change pays, until a later feature makes it free.
  [MOODS]: entry('trait', [{ type: 'uses', term: 2, recharge: 'long' }], { modes: { duration: TEN_ROUNDS, freeChangeWith: trait('mastery') } }),
  [option('calm')]: entry('option', [], {}, MOODS),
  [option('fierce')]: entry('option', [ac(2)], {}, MOODS),
  [trait('mastery')]: entry('trait', []),
  // Two at once.
  [TWINS]: entry('trait', [], { modes: { max: 2, lasts: 'removed' } }),
  [option('one')]: entry('option', [], {}, TWINS),
  [option('two')]: entry('option', [], {}, TWINS),
  [option('three')]: entry('option', [], {}, TWINS),
  // No modes: its own use first, then focus.
  [trait('sprint')]: entry('trait', [{ type: 'uses', term: 1, recharge: 'long' }, { type: 'spends', pool: 'focus', cost: 1, own: 'first' }]),
  [trait('idle')]: entry('trait', []),
};

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));
const packWith = (over: Record<string, unknown> = {}) => ({
  kind: 'pack', format: 1, id: 'table', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '1.0.0' }], entries: { ...entries, ...over },
});
const packs = srdEngine.loadPacks([srd, packWith()]);
const handlers = createHandlers(srdEngine, packs);
const rules = createRulesCheck(srdEngine, packs);

/** Alice's level 5 monk and Bob's level 1 fighter. */
function table(species = 'table:species/shaper'): Session {
  const s = campaign(handlers, rules);
  s.dm('createCharacter', create({ species, class: MONK }));
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  for (let at = 2; at <= 5; at++) s.dm('gainLevel', { character: HERO, class: MONK });
  s.dm('createCharacter', create({ id: ALLY, name: 'Sef', class: 'srd52:class/fighter' }));
  s.dm('assignCharacter', { character: ALLY, person: BOB });
  return s;
}

const hero = (s: Session, id = HERO) => {
  const c = s.state.characters[id];
  if (!c) throw new Error(`no ${id}`);
  return c;
};
const sheet = (s: Session, id = HERO) => {
  const derived = sheetOf(srdEngine, packs, hero(s, id));
  if (!derived) throw new Error('no sheet');
  return derived;
};
const key = (fact: Fact): string => commandKey(fact.command as Command);
const on = (s: Session, id = HERO): string[] => Object.values(hero(s, id).effects).map((e) => (e.source.kind === 'entry' ? e.source.entry : '')).toSorted();
const used = (s: Session, resource: string): number => hero(s).resources[resource]?.used ?? 0;
const held = (s: Session): number => hero(s).resources[MARKS]?.held ?? 0;

let next = 0;
const eff = (): string => `eff_mode${String(++next).padStart(4, '0')}`;
const useArgs = (feature: string, mode: string | null, over: Record<string, unknown> = {}) => ({
  character: HERO, feature, option: mode === null ? null : option(mode),
  effect: mode === null ? null : { targets: { [HERO]: eff() }, duration: TEN_ROUNDS, lasts: 'longRest' },
  pay: true, keep: false, combat: null, ...over,
});
const use = (s: Session, feature: string, mode: string | null, over: Record<string, unknown> = {}): Fact => s.send(alice, 'useFeature', useArgs(feature, mode, over));
const accepted = { status: 'accepted' };

describe('a mode', () => {
  it('changes the sheet while it is on, and one undo takes back cost and effect together', () => {
    const s = table();
    const before = sheet(s);
    const fact = use(s, FORMS, 'scale');
    expect(fact).toMatchObject(accepted);
    expect(used(s, FOCUS)).toBe(2);
    expect(sheet(s).armorClass).toBe(before.armorClass + 1);
    expect(sheet(s).defenses.resistance).toContain('fire');
    expect(s.send(alice, 'undo', { command: key(fact) })).toMatchObject(accepted);
    expect([on(s), used(s, FOCUS), sheet(s).armorClass]).toEqual([[], 0, before.armorClass]);
  });

  it('gives its armor formula and its flying speed, which the monk\'s own bonus raises', () => {
    const s = table();
    use(s, FORMS, 'stone');
    expect(sheet(s).armorClass).toBe(16 + 2 + 3);
    use(s, FORMS, 'wind');
    expect(sheet(s).movement).toMatchObject({ fly: 70 });
  });

  it('replaces the one that was on, and one undo brings it back', () => {
    const s = table();
    use(s, FORMS, 'scale');
    const change = use(s, FORMS, 'wind');
    expect(on(s)).toEqual([option('wind')]);
    expect(used(s, FOCUS)).toBe(2);
    s.send(alice, 'undo', { command: key(change) });
    expect(on(s)).toEqual([option('scale')]);
  });

  it('put on again pays again and starts over, alone', () => {
    const s = table();
    use(s, FORMS, 'scale');
    expect(use(s, FORMS, 'scale')).toMatchObject(accepted);
    expect(on(s)).toEqual([option('scale')]);
    expect(used(s, FOCUS)).toBe(4);
    expect(use(s, FORMS, 'scale')).toMatchObject({ status: 'rejected', reasons: [{ code: 'noUsesLeft', params: { left: 1 } }] });
    // A change is free, so it needs nothing left.
    expect(use(s, FORMS, 'wind')).toMatchObject(accepted);
  });

  it('on an ally changes the ally, and needs nobody; replacing it takes it off them', () => {
    const s = table();
    const before = sheet(s, ALLY).armorClass;
    const both = { targets: { [HERO]: eff(), [ALLY]: eff() }, duration: null, lasts: 'shortRest' };
    expect(use(s, AURAS, 'shell', { effect: both })).toMatchObject(accepted);
    expect(sheet(s, ALLY).armorClass).toBe(before + 1);
    expect(use(s, AURAS, 'thorn')).toMatchObject(accepted);
    expect([on(s), on(s, ALLY)]).toEqual([[option('thorn')], []]);
  });

  it('is predicted as the table applies it', () => {
    const s = table();
    const args = useArgs(FORMS, 'scale');
    expect(predict(aliceView(s), { type: 'useFeature', v: 1, args }, handlers, rules)).toEqual({ kind: 'applied', effects: s.send(alice, 'useFeature', args).effects });
  });

  it("another player's use of it waits for the DM", () => {
    const s = table();
    expect(s.send(bob, 'useFeature', useArgs(FORMS, 'scale'))).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
  });
});

describe('what a change costs', () => {
  it('only the change pays, where the first is free', () => {
    const s = table();
    use(s, AURAS, 'shell');
    expect(used(s, auraUses)).toBe(0);
    use(s, AURAS, 'thorn');
    use(s, AURAS, 'shell');
    expect(used(s, auraUses)).toBe(2);
    expect(use(s, AURAS, 'thorn').reasons).toEqual([{ code: 'noUsesLeft', params: { left: 0 } }]);
  });

  it('every time, until an entry the character holds makes the change free', () => {
    const s = table();
    use(s, MOODS, 'calm');
    use(s, MOODS, 'fierce');
    expect(used(s, moodUses)).toBe(2);
    const elder = table('table:species/elder');
    use(elder, MOODS, 'calm');
    use(elder, MOODS, 'fierce');
    expect(used(elder, moodUses)).toBe(1);
  });

  it('a free change lasts no longer than the mode it replaces, a paid one starts over', () => {
    const s = table();
    use(s, FORMS, 'scale', { effect: { targets: { [HERO]: eff() }, duration: { rounds: 3, at: 'end' }, lasts: 'shortRest' } });
    use(s, FORMS, 'wind');
    expect(Object.values(hero(s).effects)[0]).toMatchObject({ duration: { rounds: 3, at: 'end' }, lasts: 'shortRest' });
    use(s, MOODS, 'calm', { effect: { targets: { [HERO]: eff() }, duration: { rounds: 3, at: 'end' }, lasts: 'shortRest' } });
    use(s, MOODS, 'fierce');
    expect(Object.values(hero(s).effects).find((e) => e.source.kind === 'entry' && e.source.entry === option('fierce'))).toMatchObject({ duration: TEN_ROUNDS, lasts: 'longRest' });
  });
});

describe('several modes at once', () => {
  it('as many as the feature allows; past that one must end first', () => {
    const s = table();
    use(s, TWINS, 'one');
    use(s, TWINS, 'two');
    expect(use(s, TWINS, 'three').reasons).toEqual([{ code: 'modesFull' }]);
    const [id] = Object.keys(hero(s).effects);
    s.send(alice, 'endEffect', { character: HERO, effect: id });
    expect(use(s, TWINS, 'three')).toMatchObject(accepted);
    expect(on(s)).toHaveLength(2);
  });

  it('none on a character with as many effects as it may have', () => {
    const s = table();
    for (let n = 0; n < MAX_EFFECTS; n++) s.dm('addEffect', { targets: { [HERO]: `eff_many${n}` }, effect: { source: { kind: 'custom', name: 'Blessed', note: '', changes: [] }, cause: null, concentration: false, duration: null, lasts: 'removed' }, combat: null });
    expect(use(s, TWINS, 'one').reasons).toEqual([{ code: 'tooManyEffects' }]);
  });

  it('modes of two features do not replace each other', () => {
    const s = table();
    use(s, FORMS, 'scale');
    use(s, AURAS, 'shell');
    expect(on(s)).toEqual([option('scale'), option('shell')]);
  });
});

describe('a mode ends with its time', () => {
  const start = (s: Session): void => {
    expect(s.dm('startCombat', { combat: 'cmb_fight01', combatants: [{ kind: 'character', id: 'cbt_hero', character: HERO }, { kind: 'character', id: 'cbt_ally', character: ALLY }] })).toMatchObject(accepted);
    for (const [combatant, value] of [['cbt_hero', 20], ['cbt_ally', 10]] as const) s.dm('setInitiative', { combat: 'cmb_fight01', combatant, value });
    s.dm('nextTurn', { combat: 'cmb_fight01', from: null });
  };
  const inFight = (rounds: number) => ({ effect: { targets: { [HERO]: eff() }, duration: { rounds, at: 'start' }, lasts: 'longRest' }, combat: 'cmb_fight01' });
  const turn = (s: Session): Fact => s.dm('nextTurn', { combat: 'cmb_fight01', from: s.state.combat?.turn });

  it('with its duration, a free change included, and its points go with it', () => {
    const s = table();
    start(s);
    expect(use(s, FORMS, 'scale', inFight(1))).toMatchObject(accepted);
    s.send(alice, 'restoreResource', { character: HERO, resource: MARKS, amount: 2 });
    expect(use(s, FORMS, 'wind', inFight(10))).toMatchObject(accepted);
    expect(held(s)).toBe(2);
    turn(s);
    expect(on(s)).toEqual([option('wind')]);
    const last = turn(s);
    expect([on(s), held(s)]).toEqual([[], 0]);
    s.dm('undo', { command: key(last) });
    expect([on(s), held(s)]).toEqual([[option('wind')], 2]);
  });

  it("at the end of another player's turn, without waiting for the DM", () => {
    const s = table();
    start(s);
    use(s, FORMS, 'scale', inFight(1));
    s.send(alice, 'restoreResource', { character: HERO, resource: MARKS, amount: 1 });
    turn(s);
    expect(s.send(bob, 'endMyTurn', { combat: 'cmb_fight01', from: 'cbt_ally' })).toMatchObject(accepted);
    expect([on(s), held(s)]).toEqual([[], 0]);
  });

  it('with the fight and with a rest', () => {
    const s = table();
    start(s);
    use(s, FORMS, 'scale', inFight(10));
    s.dm('endCombat', { combat: 'cmb_fight01' });
    expect(on(s)).toEqual([]);
    use(s, AURAS, 'shell', { effect: { targets: { [HERO]: eff() }, duration: null, lasts: 'shortRest' } });
    s.send(alice, 'shortRest', { character: HERO });
    expect(on(s)).toEqual([]);
  });

  it('refuses a use from a fight that is over', () => {
    expect(use(table(), FORMS, 'scale', { combat: 'cmb_old00001' }).reasons).toEqual([{ code: 'staleCombat' }]);
  });
});

describe('a counter that lives with the modes', () => {
  it('is kept while one is on and emptied when the last ends; an undo gives it back up to its maximum', () => {
    const s = table();
    use(s, FORMS, 'scale');
    s.send(alice, 'restoreResource', { character: HERO, resource: MARKS, amount: 2 });
    use(s, AURAS, 'shell');
    const [aura] = Object.entries(hero(s).effects).filter(([, e]) => e.source.kind === 'entry' && e.source.entry === option('shell')).map(([id]) => id);
    s.send(alice, 'endEffect', { character: HERO, effect: aura });
    expect(held(s)).toBe(2);
    const [form] = Object.keys(hero(s).effects);
    const end = s.send(alice, 'endEffect', { character: HERO, effect: form });
    expect(end).toMatchObject(accepted);
    expect(held(s)).toBe(0);
    s.send(alice, 'restoreResource', { character: HERO, resource: MARKS, amount: 2 });
    expect(s.send(alice, 'undo', { command: key(end) })).toMatchObject({ status: 'accepted', reasons: [{ code: 'capped' }] });
    expect(held(s)).toBe(3);
  });
});

describe('a feature with no modes', () => {
  it('takes its own use first, then the points', () => {
    const s = table();
    use(s, trait('sprint'), null);
    expect([used(s, `uses:${trait('sprint')}`), used(s, FOCUS)]).toEqual([1, 0]);
    use(s, trait('sprint'), null);
    expect([used(s, `uses:${trait('sprint')}`), used(s, FOCUS)]).toEqual([1, 1]);
  });

  it('is Rage too: it takes a use, and used again it takes its own place', () => {
    const s = campaign(handlers, rules);
    s.dm('createCharacter', create({ class: 'srd52:class/barbarian' }));
    s.dm('assignCharacter', { character: HERO, person: ALICE });
    const rage = () => use(s, 'srd52:feature/barbarian-rage', null, { effect: { targets: { [HERO]: eff() }, duration: { rounds: 100, at: 'end' }, lasts: 'longRest' } });
    expect(rage()).toMatchObject(accepted);
    rage();
    expect([used(s, 'rage:barbarian'), on(s)]).toEqual([2, ['srd52:feature/barbarian-rage']]);
  });

  it('refuses what has nothing to spend or to put, what the character lacks, and a mode of another feature', () => {
    const s = table();
    expect(use(s, trait('idle'), null).reasons).toEqual([{ code: 'nothingToUse' }]);
    expect(use(s, 'srd52:feature/barbarian-rage', null).reasons).toEqual([{ code: 'noFeature' }]);
    expect(use(s, FORMS, null).reasons).toEqual([{ code: 'chooseMode' }]);
    expect(use(s, FORMS, 'shell').reasons).toEqual([{ code: 'notAMode' }]);
    expect(use(s, trait('sprint'), 'shell').reasons).toEqual([{ code: 'notAMode' }]);
    expect(use(s, FORMS, 'scale', { effect: null }).reasons).toEqual([{ code: 'invalidArgs' }]);
  });
});

describe('always a way out by hand', () => {
  const spent = (): Session => {
    const s = table();
    s.send(alice, 'useResource', { character: HERO, resource: FOCUS, amount: 5 });
    return s;
  };
  const asDm = (s: Session, feature: string, mode: string | null, over: Record<string, unknown> = {}): Fact => s.dm('useFeature', useArgs(feature, mode, over));

  it('used without paying: the DM at once, a player by request', () => {
    const s = spent();
    expect(asDm(s, FORMS, 'scale', { pay: false })).toMatchObject({ status: 'accepted', exceptions: ['featureNotPaid'] });
    expect([on(s), used(s, FOCUS)]).toEqual([[option('scale')], 5]);
    const asked = use(spent(), FORMS, 'scale', { pay: false });
    expect(asked).toMatchObject({ status: 'pending', reasons: [{ code: 'rules' }], exceptions: ['featureNotPaid'] });
  });

  it('not paying for what is free breaks nothing', () => {
    expect(use(table(), AURAS, 'shell', { pay: false })).toMatchObject(accepted);
  });

  it('a mode more than allowed: the DM at once, a player by request', () => {
    const s = table();
    use(s, FORMS, 'scale');
    const asked = use(s, FORMS, 'wind', { keep: true });
    expect(asked).toMatchObject({ status: 'pending', exceptions: ['modeLimit'] });
    expect(s.dm('approve', { command: key(asked) })).toMatchObject(accepted);
    expect(on(s)).toEqual([option('scale'), option('wind')]);
    expect(asDm(s, FORMS, 'stone', { keep: true, pay: false })).toMatchObject(accepted);
    expect(on(s)).toHaveLength(3);
  });

  it('ended before its time, by a player too when the DM put it on', () => {
    const s = table();
    for (const by of ['player', 'dm']) {
      asDm(s, FORMS, 'scale');
      const args = { character: HERO, effect: Object.keys(hero(s).effects)[0] };
      expect(by === 'dm' ? s.dm('endEffect', args) : s.send(alice, 'endEffect', args)).toMatchObject(accepted);
      expect(on(s)).toEqual([]);
    }
  });

  it('put on again without paying, through addEffect: the DM at once, a player by request', () => {
    const s = spent();
    const args = () => ({
      targets: { [HERO]: eff() },
      effect: { source: { kind: 'entry', entry: option('scale') }, cause: { character: HERO }, concentration: false, duration: null, lasts: 'longRest' },
      combat: null,
    });
    expect(s.send(alice, 'addEffect', args())).toMatchObject({ status: 'pending', exceptions: ['featureNotPaid'] });
    expect(s.dm('addEffect', args())).toMatchObject(accepted);
    expect(s.send(alice, 'addEffect', { ...args(), effect: { ...args().effect, source: { kind: 'entry', entry: option('wind') } } }).exceptions?.toSorted()).toEqual(['featureNotPaid', 'modeLimit']);
  });

  it('a mode of a feature the cause does not have is still an exception', () => {
    const s = table();
    const fact = s.send(bob, 'addEffect', {
      targets: { [ALLY]: eff() },
      effect: { source: { kind: 'entry', entry: option('scale') }, cause: { character: ALLY }, concentration: false, duration: null, lasts: 'longRest' },
      combat: null,
    });
    expect(fact.exceptions).toContain('effectSource');
  });

  it('the counter that lives with the modes moves to any value, with no mode on', () => {
    for (const by of ['player', 'dm']) {
      const s = table();
      const move = (type: string, amount: number): Fact => {
        const args = { character: HERO, resource: MARKS, amount };
        return by === 'dm' ? s.dm(type, args) : s.send(alice, type, args);
      };
      expect(move('restoreResource', 3)).toMatchObject(accepted);
      expect(held(s)).toBe(3);
      expect(move('useResource', 3)).toMatchObject(accepted);
      expect(held(s)).toBe(0);
    }
  });

  it('a forced armor class wins over the base of a mode and keeps its bonus; a player asks for it', () => {
    const s = table();
    expect(s.send(alice, 'setOverride', { character: HERO, key: 'ac', value: 19 }).status).toBe('pending');
    s.dm('setOverride', { character: HERO, key: 'ac', value: 19 });
    use(s, FORMS, 'stone');
    expect(sheet(s).armorClass).toBe(19);
    expect(srdEngine.explain(toRules(hero(s)), packs, { kind: 'ac' })).toMatchObject({ total: 19, forced: true });
    use(s, AURAS, 'shell');
    expect(sheet(s).armorClass).toBe(20);
    s.dm('addEffect', {
      targets: { [HERO]: eff() },
      effect: { source: { kind: 'entry', entry: 'srd52:spell/mage-armor' }, cause: null, concentration: false, duration: null, lasts: 'longRest' },
      combat: null,
    });
    expect(sheet(s).armorClass).toBe(20);
  });

  it('a forced maximum gives uses the sheet did not have; a player asks for it', () => {
    const s = spent();
    const args = { character: HERO, key: overrideKeys.resource(FOCUS), value: 7 };
    expect(s.send(alice, 'setOverride', args).status).toBe('pending');
    expect(s.dm('setOverride', args)).toMatchObject(accepted);
    expect(use(s, FORMS, 'scale')).toMatchObject(accepted);
  });
});

describe('a pack whose modes are malformed is refused', () => {
  const load = (over: Record<string, unknown>) => () => srdEngine.loadPacks([srd, packWith(over)]);
  it.each([
    ['an unknown field', { [MOODS]: entry('trait', [], { modes: { many: 2 } }) }, /data\.modes/],
    ['a counter that starts full', { [trait('idle')]: entry('trait', [], { livesWith: FORMS }) }, /filled in play/],
  ])('%s', (_what, over, message) => {
    expect(load(over)).toThrow(message);
  });

  it('a name that leads nowhere is skipped and listed', () => {
    const uses = [{ type: 'uses', term: 1, recharge: 'long' }];
    const loaded = load({
      [MOODS]: entry('trait', [], { modes: { freeChangeWith: trait('nowhere') } }),
      [trait('idle')]: entry('trait', uses, { fills: 'play', livesWith: trait('sprint') }),
    })();
    expect(loaded.skipped.map((x) => [x.entry, x.what])).toEqual([[MOODS, trait('nowhere')], [trait('idle'), trait('sprint')]]);
    expect(loaded.modes(MOODS)?.freeChangeWith).toBeNull();
    expect(loaded.livesWith(`uses:${trait('idle')}`)).toBeNull();
  });
});
