// Repair by hand: an override key for every number the sheet shows, and `correct` for the stored values no
// other command sets. Vex is a level 1 warlock; with a wizard level she casts with two classes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveKey } from '../src/rules/overrides.ts';
import { CHARACTER_FIELDS, commandKey, createHandlers, srdEngine, overrideKeys, toRules, type Character, type Command, type ItemInstance } from '../src/index.ts';
import { alice, handlers, HERO, packs, Session, withHero } from './session.ts';

const WARLOCK = 'srd52:class/warlock';
const WIZARD = 'srd52:class/wizard';
const DAGGER = 'srd52:item/dagger';
const RECOVERY = 'uses:srd52:feature/wizard-arcane-recovery';

const hero = (s: Session): Character => {
  const c = s.state.characters[HERO];
  if (!c) throw new Error('no hero');
  return c;
};

/** Vex with a wizard level and two daggers in hand. */
function armedMage(): Session {
  const s = withHero();
  s.dm('gainLevel', { character: HERO, class: WIZARD });
  s.dm('addItem', { character: HERO, id: 'itm_dagger01', item: DAGGER, quantity: 2 });
  s.dm('equip', { character: HERO, instance: 'itm_dagger01' });
  return s;
}

const force = (s: Session, key: string, value: number | null, note?: string) =>
  s.dm('setOverride', { character: HERO, key, value, ...(note === undefined ? {} : { note }) });

const correct = (s: Session, args: Record<string, unknown>) => s.dm('correct', { character: HERO, ...args });

describe('every number of the sheet can be forced', () => {
  it("a second casting class's save DC and spell attack, apart from the first's", () => {
    const s = armedMage();
    expect(force(s, overrideKeys.spellDc(WIZARD), 15).status).toBe('accepted');
    expect(force(s, overrideKeys.spellAttack(WIZARD), 7).status).toBe('accepted');
    const sheet = s.sheet(HERO);
    expect(sheet.spellcasting.map((c) => [c.class, c.saveDc, c.attackBonus])).toEqual([[WARLOCK, 13, 5], [WIZARD, 15, 7]]);
    expect(sheet.overridden[`spellDc.${WIZARD}`]).toEqual({ value: 15, computed: 13 });
    const rules = toRules(hero(s));
    expect(srdEngine.explain(rules, packs, { kind: 'spellDc', class: WIZARD })).toMatchObject({ total: 15, forced: true });
    expect(srdEngine.explain(rules, packs, { kind: 'spellDc', class: WARLOCK })).toEqual({
      total: 13,
      forced: false,
      parts: [{ part: 'base', value: 8, ref: null }, { part: 'ability', value: 3, ref: 'cha' }, { part: 'proficiency', value: 2, ref: null }],
    });
  });

  it("the key of every class, which the first builds wrote, is still read, a class's key wins, and it can only be taken away", () => {
    const s = armedMage();
    s.state = { ...s.state, characters: { ...s.state.characters, [HERO]: { ...hero(s), overrides: { spellDc: { value: 14, computed: 13 } } } } };
    force(s, overrideKeys.spellDc(WIZARD), 16);
    expect(s.sheet(HERO).spellcasting.map((c) => c.saveDc)).toEqual([14, 16]);
    expect(force(s, 'spellDc', 15).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(force(s, 'spellDc', null).status).toBe('accepted');
    expect(s.sheet(HERO).spellcasting.map((c) => c.saveDc)).toEqual([13, 16]);
  });

  it("an attack's bonus and the fixed part of its damage", () => {
    const s = armedMage();
    expect(force(s, overrideKeys.attackBonus(DAGGER), 6).status).toBe('accepted');
    expect(force(s, overrideKeys.attackDamage(DAGGER), 4).status).toBe('accepted');
    const dagger = s.sheet(HERO).attacks.find((a) => a.source === DAGGER);
    expect(dagger).toMatchObject({ attackBonus: 6, damage: { dice: '1d4', bonus: 4 } });
    expect(srdEngine.explain(toRules(hero(s)), packs, { kind: 'attack', source: DAGGER })).toMatchObject({ total: 6, forced: true });
    expect(force(s, overrideKeys.attackBonus(null), 3).status).toBe('rejected');
  });

  it("a skill's proficiency level, up or down, which moves its bonus and passive Perception", () => {
    const s = armedMage();
    const perception = 'srd52:skill/perception';
    const before = s.sheet(HERO).skills.find((x) => x.id === perception);
    expect(before).toMatchObject({ level: 'none', bonus: 1 });
    expect(force(s, overrideKeys.skillLevel(perception), 3, 'a blessing of the old god').status).toBe('accepted');
    const sheet = s.sheet(HERO);
    expect(sheet.skills.find((x) => x.id === perception)).toMatchObject({ level: 'expertise', proficient: true, bonus: 5 });
    expect(sheet.passivePerception).toBe(15);
    expect(sheet.overridden[overrideKeys.skillLevel(perception)]).toEqual({ value: 3, computed: 0 });
    expect(srdEngine.explain(toRules(hero(s)), packs, { kind: 'skill', id: perception })).toMatchObject({
      total: 5,
      forced: true,
      parts: [{ part: 'ability', value: 1, ref: 'wis' }, { part: 'proficiency', value: 2, ref: null }, { part: 'expertise', value: 2, ref: null }],
    });
    // A forced number still wins over the level.
    force(s, `skill.${perception}`, 9);
    expect(s.sheet(HERO).skills.find((x) => x.id === perception)).toMatchObject({ level: 'expertise', bonus: 9 });
  });

  it('a proficient skill taken down to half, and a level outside the four refused', () => {
    const s = armedMage();
    const arcana = 'srd52:skill/arcana';
    expect(s.sheet(HERO).skills.find((x) => x.id === arcana)).toMatchObject({ level: 'proficient', bonus: 5 });
    force(s, overrideKeys.skillLevel(arcana), 1);
    expect(s.sheet(HERO).skills.find((x) => x.id === arcana)).toMatchObject({ level: 'half', proficient: false, bonus: 4 });
    expect(force(s, overrideKeys.skillLevel(arcana), 4).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.send(alice, 'setOverride', { character: HERO, key: overrideKeys.skillLevel(arcana), value: 2 }).status).toBe('pending');
  });

  it('passive Perception, after a forced Perception', () => {
    const s = armedMage();
    force(s, 'skill.srd52:skill/perception', 5);
    expect(s.sheet(HERO).passivePerception).toBe(15);
    force(s, 'passivePerception', 18);
    expect(s.sheet(HERO).passivePerception).toBe(18);
    expect(srdEngine.explain(toRules(hero(s)), packs, { kind: 'passivePerception' })).toMatchObject({ total: 18, forced: true });
  });

  it('slots by level, pact slots, a resource, hit dice and attunement, which play then counts against', () => {
    const s = armedMage();
    for (const [key, value] of [[overrideKeys.slots(2), 1], ['pactSlots', 2], [overrideKeys.resource(RECOVERY), 2], [overrideKeys.hitDice('d6'), 3], ['attunement', 4]] as const) {
      expect(force(s, key, value).status).toBe('accepted');
    }
    const sheet = s.sheet(HERO);
    expect(sheet.spellSlots.slice(0, 2)).toEqual([2, 1]);
    expect(sheet.pactSlots).toEqual({ level: 1, count: 2 });
    expect(sheet.resources.find((r) => r.id === RECOVERY)?.max).toBe(2);
    expect(sheet.hitPoints.hitDice).toEqual({ d8: 1, d6: 3 });
    expect(sheet.attunement).toEqual({ used: 0, max: 4 });
    expect(s.send(alice, 'spendSlot', { character: HERO, level: 2 }).status).toBe('accepted');
    expect(s.send(alice, 'spendSlot', { character: HERO, pact: true }).status).toBe('accepted');
    expect(s.send(alice, 'spendSlot', { character: HERO, pact: true }).status).toBe('accepted');
  });

  it('a forced attunement maximum is the one the rule counts against', () => {
    const s = withHero();
    for (const [i, item] of ['srd52:item/ring-of-protection', 'srd52:item/cloak-of-protection', 'srd52:item/bracers-of-defense', 'srd52:item/ring-of-evasion'].entries()) {
      expect(s.dm('addItem', { character: HERO, id: `itm_magic00${i}`, item, quantity: 1 }).status).toBe('accepted');
      expect(s.dm('attune', { character: HERO, instance: `itm_magic00${i}` }).status).toBe('accepted');
    }
    expect(s.sheet(HERO).warnings).toContainEqual({ code: 'attunementTooMany', params: { count: 4, max: 3 } });
    force(s, 'attunement', 4);
    expect(s.sheet(HERO).warnings.map((w) => w.code)).not.toContain('attunementTooMany');
  });

  it('keeps the note beside the forced value', () => {
    const s = armedMage();
    force(s, 'ac', 18, 'the engine misses the bracers');
    expect(hero(s).overrides['ac']).toEqual({ value: 18, computed: 12, note: 'the engine misses the bracers' });
    force(s, 'ac', 17);
    expect(hero(s).overrides['ac']).toEqual({ value: 17, computed: 12 });
  });

  it('refuses keys it does not know and values out of range', () => {
    const s = armedMage();
    for (const key of ['slots.0', 'slots.10', 'hitDice.d20', 'attackBonus.', 'pactSlots.1']) expect(force(s, key, 1).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(force(s, overrideKeys.slots(1), 21).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(force(s, overrideKeys.resource('uses:srd52:feature/none'), 1).reasons).toEqual([{ code: 'noSuchValue' }]);
  });
});

describe('correct', () => {
  it('sets the hit points of a level, within the die, and the bonus to the maximum', () => {
    const s = armedMage();
    expect(s.sheet(HERO).hitPoints.max).toBe(16);
    expect(correct(s, { field: 'hpRoll', class: WIZARD, level: 1, value: 2, note: 'rolled a 2' }).status).toBe('accepted');
    expect(s.sheet(HERO).hitPoints.max).toBe(14);
    expect(correct(s, { field: 'hpRoll', class: WIZARD, level: 1, value: 7 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(correct(s, { field: 'hpRoll', class: WIZARD, level: 2, value: 3 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(correct(s, { field: 'hpRoll', class: 'srd52:class/bard', level: 1, value: 3 }).reasons).toEqual([{ code: 'noSuchClass' }]);
    correct(s, { field: 'bonusMax', value: 5 });
    expect(hero(s).hp.bonusMax).toBe(5);
  });

  it('changes a subclass without taking levels away', () => {
    const s = withHero();
    for (let i = 0; i < 2; i += 1) s.dm('gainLevel', { character: HERO, class: WARLOCK });
    s.dm('gainLevel', { character: HERO, class: WARLOCK, subclass: 'srd52:subclass/fiend-patron' });
    const levels = hero(s).classes[0]?.levels;
    expect(correct(s, { field: 'subclass', class: WARLOCK, subclass: null }).status).toBe('accepted');
    expect(hero(s).classes[0]).toMatchObject({ subclass: null, levels });
    expect(correct(s, { field: 'subclass', class: WARLOCK, subclass: 'srd52:class/bard' }).reasons).toEqual([{ code: 'unknownContent' }]);
  });

  it('moves a counter by the difference from what its author saw, so a change made meanwhile still counts', () => {
    const s = withHero();
    s.dm('setTempHp', { character: HERO, amount: 8 });
    // Alice took 3 damage on her temporary hit points while the DM was setting them from 8 to 5.
    s.send(alice, 'applyDamage', { character: HERO, amount: 3 });
    expect(correct(s, { field: 'tempHp', from: 8, to: 5 }).effects).toEqual([{ op: 'add', path: ['characters', HERO, 'hp', 'temp'], by: -3 }]);
    expect(hero(s).hp.temp).toBe(2);
    expect(correct(s, { field: 'tempHp', from: 5, to: 0 }).reasons).toEqual([{ code: 'outOfRange', params: { now: 2, by: -5 } }]);
  });

  it('death saves, hit dice spent, inspiration', () => {
    const s = withHero();
    s.send(alice, 'applyDamage', { character: HERO, amount: 10 });
    s.send(alice, 'applyDamage', { character: HERO, amount: 1 });
    correct(s, { field: 'deathSaves', which: 'failures', from: 1, to: 0 });
    expect(hero(s).deathSaves).toEqual({ successes: 0, failures: 0 });
    s.send(alice, 'spendHitDie', { character: HERO, die: 'd8', roll: 4 });
    correct(s, { field: 'hitDiceUsed', die: 'd8', from: 1, to: 0 });
    expect(hero(s).hitDice.used).toEqual({ d8: 0 });
    expect(correct(s, { field: 'hitDiceUsed', die: 'd8', from: 0, to: 2 }).reasons?.[0]?.code).toBe('outOfRange');
    correct(s, { field: 'inspiration', from: 0, to: 1 });
    expect(hero(s).inspiration).toBe(1);
  });

  it("a resource's uses, with its record put the first time", () => {
    const s = armedMage();
    expect(correct(s, { field: 'resourceUsed', resource: RECOVERY, from: 0, to: 1 }).effects).toEqual([
      { op: 'put', path: ['characters', HERO, 'resources', RECOVERY], value: { used: 1 }, prev: null },
    ]);
    correct(s, { field: 'resourceUsed', resource: RECOVERY, from: 1, to: 0 });
    expect(hero(s).resources[RECOVERY]).toEqual({ used: 0 });
    expect(correct(s, { field: 'resourceUsed', resource: RECOVERY, from: 0, to: 2 }).reasons?.[0]?.code).toBe('outOfRange');
    expect(correct(s, { field: 'resourceUsed', resource: 'uses:none', from: 0, to: 1 }).reasons).toEqual([{ code: 'noResource' }]);
  });

  it("an item's quantity and charges", () => {
    const s = armedMage();
    correct(s, { field: 'itemQuantity', instance: 'itm_dagger01', from: 2, to: 5 });
    correct(s, { field: 'itemCharges', instance: 'itm_dagger01', from: 0, to: 3 });
    expect(hero(s).inventory['itm_dagger01']).toMatchObject({ quantity: 5, charges: 3 });
    expect(correct(s, { field: 'itemQuantity', instance: 'itm_dagger01', from: 5, to: 0 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(correct(s, { field: 'itemCharges', instance: 'itm_nothing1', from: 0, to: 1 }).reasons).toEqual([{ code: 'noItem' }]);
  });

  it("a player's request past a bound is refused when sent, and stops at the bound when the DM approves it later", () => {
    const s = withHero();
    s.dm('setTempHp', { character: HERO, amount: 8 });
    const asked = s.send(alice, 'correct', { character: HERO, field: 'tempHp', from: 8, to: 2 });
    expect(asked.status).toBe('pending');
    // Meanwhile damage took 7 of the 8.
    s.send(alice, 'applyDamage', { character: HERO, amount: 7 });
    expect(hero(s).hp.temp).toBe(1);
    const approved = s.dm('approve', { command: commandKey(asked.command as Command) });
    expect(approved).toMatchObject({ status: 'accepted', effects: [{ op: 'add', path: ['characters', HERO, 'hp', 'temp'], by: -1 }], reasons: [{ code: 'capped' }] });
    expect(hero(s).hp.temp).toBe(0);
  });

  it('refuses when sent a move that would leave its bounds, as the author sees it at once', () => {
    const s = withHero();
    expect(s.send(alice, 'correct', { character: HERO, field: 'inspiration', from: 0, to: 2 }).reasons).toEqual([{ code: 'invalidArgs' }]);
    expect(s.send(alice, 'correct', { character: HERO, field: 'deathSaves', which: 'failures', from: 1, to: 0 }).reasons).toEqual([{ code: 'outOfRange', params: { now: 0, by: -1 } }]);
  });

  it('an undo keeps a counter within the bounds the correction keeps', () => {
    const s = armedMage();
    const undo = (f: ReturnType<typeof correct>) => s.dm('undo', { command: commandKey(f.command as Command) });
    correct(s, { field: 'inspiration', from: 0, to: 1 });
    const lowered = correct(s, { field: 'inspiration', from: 1, to: 0 });
    correct(s, { field: 'inspiration', from: 0, to: 1 });
    expect(undo(lowered)).toMatchObject({ status: 'accepted', effects: [], reasons: [{ code: 'capped' }] });
    expect(hero(s).inspiration).toBe(1);
    const raised = correct(s, { field: 'itemQuantity', instance: 'itm_dagger01', from: 2, to: 5 });
    correct(s, { field: 'itemQuantity', instance: 'itm_dagger01', from: 5, to: 1 });
    expect(undo(raised)).toMatchObject({ status: 'accepted', reasons: [{ code: 'capped' }] });
    expect(hero(s).inventory['itm_dagger01']?.quantity).toBe(1);
  });

  it("a subclass of another class breaks a rule: recorded for the DM, waiting for the DM from a player", () => {
    const s = withHero();
    const evoker = { field: 'subclass', class: WARLOCK, subclass: 'srd52:subclass/evoker' };
    expect(s.send(alice, 'correct', { character: HERO, ...evoker }).status).toBe('pending');
    expect(correct(s, evoker)).toMatchObject({ status: 'accepted', exceptions: ['subclassMismatch'] });
  });

  it("is an override: a player's correction waits for the DM, and is undone like any command", () => {
    const s = withHero();
    const asked = s.send(alice, 'correct', { character: HERO, field: 'inspiration', from: 0, to: 1, note: 'the DM gave it last session' });
    expect(asked.status).toBe('pending');
    expect(hero(s).inspiration).toBe(0);
    const done = correct(s, { field: 'bonusMax', value: 3 });
    expect(s.dm('undo', { command: commandKey(done.command as Command) }).status).toBe('accepted');
    expect(hero(s).hp.bonusMax).toBe(0);
  });
});

describe('override keys through aliases', () => {
  const RETIRED = 'homebrew:skill/old-perception';
  const PERCEPTION = 'srd52:skill/perception';
  const aliased = srdEngine.loadPacks([
    JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as unknown,
    {
      kind: 'pack', format: 1, id: 'homebrew', version: '1.0.0', title: { en: 'Private' }, licence: 'private', visibility: 'players', languages: ['en'],
      entries: {}, aliases: { [RETIRED]: PERCEPTION },
    },
  ]);
  it('resolves the ids of a key, a counter included, not the unarmed strike', () => {
    expect(resolveKey(`skill.${RETIRED}`, aliased)).toBe(`skill.${PERCEPTION}`);
    expect(resolveKey(overrideKeys.attackBonus(null), aliased)).toBe('attackBonus.unarmed');
    expect(resolveKey('resource.uses:x', aliased)).toBe('resource.uses:x');
    expect(resolveKey(`resource.uses:${RETIRED}`, aliased)).toBe(`resource.uses:${PERCEPTION}`);
    expect(resolveKey('ac', aliased)).toBe('ac');
  });

  it('a key saved under a retired id still forces its number, and a live key wins over it', () => {
    const rules = toRules(hero(withHero()));
    const sheet = (overrides: Record<string, { value: number, computed: number }>) => srdEngine.derive({ ...rules, overrides }, aliased);
    expect(sheet({ [`skill.${RETIRED}`]: { value: 7, computed: 1 } }).skills.find((k) => k.id === PERCEPTION)?.bonus).toBe(7);
    expect(srdEngine.explain({ ...rules, overrides: { [`skill.${RETIRED}`]: { value: 7, computed: 1 } } }, aliased, { kind: 'skill', id: RETIRED })).toMatchObject({ forced: true });
    const both = sheet({ [`skill.${PERCEPTION}`]: { value: 4, computed: 1 }, [`skill.${RETIRED}`]: { value: 7, computed: 1 } });
    expect(both.skills.find((k) => k.id === PERCEPTION)?.bonus).toBe(4);
  });

  it('setOverride stores the live key and takes away the retired one', () => {
    const s = new Session(createHandlers(srdEngine, aliased));
    const before = withHero();
    s.state = {
      ...before.state,
      characters: { ...before.state.characters, [HERO]: { ...hero(before), overrides: { [`skill.${RETIRED}`]: { value: 7, computed: 1 } } } },
    };
    expect(s.dm('setOverride', { character: HERO, key: `skill.${RETIRED}`, value: 5 }).status).toBe('accepted');
    expect(Object.keys(hero(s).overrides)).toEqual([`skill.${PERCEPTION}`]);
  });
});

// Checked by the compiler: every field of a character and of an item, optional ones too, heads a listed path.
type Listed = keyof typeof CHARACTER_FIELDS;
type Head<P> = P extends `${infer H}.${string}` ? H : P;
type ItemField<P> = P extends `inventory.*.${infer F}` ? F : never;
const everyCharacterField: [Exclude<keyof Character, Head<Listed>>] extends [never] ? true : false = true;
const everyItemField: [Exclude<keyof ItemInstance, ItemField<Listed>>] extends [never] ? true : false = true;

/** Paths whose keys are ids, written `*`. */
const RECORDS = new Set(['inventory', 'resources']);

/** The paths of `value` down to the fields the list names, or to its leaves. */
function paths(value: unknown, prefix: string, out: Set<string>): void {
  if (Object.hasOwn(CHARACTER_FIELDS, prefix) || value === null || typeof value !== 'object') {
    out.add(prefix);
    return;
  }
  const starred = Array.isArray(value) || RECORDS.has(prefix);
  for (const [key, child] of Object.entries(value)) {
    const part = starred ? '*' : key;
    paths(child, prefix === '' ? part : `${prefix}.${part}`, out);
  }
}

/** A character with a member in each record, so every field is reached. */
function full(): Character {
  const s = armedMage();
  correct(s, { field: 'resourceUsed', resource: RECOVERY, from: 0, to: 1 });
  const c = hero(s);
  const inventory = Object.fromEntries(Object.entries(c.inventory).map(([id, item]) => [id, { ...item, lasts: { until: 'longRest' as const, of: HERO } }]));
  return { ...c, archived: true, experience: 300, inventory, resources: { ...c.resources, 'uses:filled': { used: 0, held: 1 } } };
}

describe('the list of stored fields is whole', () => {
  it('lists each stored field of a character as correctable, set by commands that exist, or not, with why', () => {
    expect([everyCharacterField, everyItemField]).toEqual([true, true]);
    const found = new Set<string>();
    paths(full(), '', found);
    expect([...found].filter((p) => !Object.hasOwn(CHARACTER_FIELDS, p))).toEqual([]);
    expect(Object.keys(CHARACTER_FIELDS).filter((p) => !found.has(p))).toEqual([]);
    for (const [path, repair] of Object.entries(CHARACTER_FIELDS)) {
      if ('by' in repair) expect(repair.by.filter((type) => !Object.hasOwn(handlers, type)), path).toEqual([]);
      if ('not' in repair) expect(repair.not.length, path).toBeGreaterThan(0);
    }
  });
});
