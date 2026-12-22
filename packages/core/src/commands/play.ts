// Play commands: hit points, conditions, spell slots, rests. The engine's rules of play give the counters after
// the change; the effects are their differences, so concurrent changes add up.
import * as v from 'valibot';
import type { Effect, Path, Roll } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import type { DerivedSheet, PlayCounters, RulesEngine, RulesPacks } from '../rules/types.ts';
import { keysFor } from '../rules/stored-ids.ts';
import type { CampaignState, Character, Combatant } from '../state/types.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { combatantId, combatId, fightOf, isFight } from './combat.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { concentrationEnd, restDrops } from './active.ts';
import { concentrationDue } from './concentration.ts';
import { counterHandlers, emptied, savedUnder } from './counters.ts';
import { dyingHandlers } from './dying.ts';
import { add, done, drop, own, put, refuse } from './effects.ts';
import { itemInstanceId } from './inventory.ts';
import { MAX_INSPIRATION, gainInspiration, grantsInspiration, inspirationHandlers } from './inspiration.ts';
import { goesAt, madeByAnother, madeDrops } from './making.ts';
import { recharge } from './recharge.ts';

const MAX_AMOUNT = 100_000;
const MAX_EXHAUSTION = 6;
const SPELL_LEVELS = 9;
const HIT_DICE = ['d6', 'd8', 'd10', 'd12'] as const;

const amount = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_AMOUNT));
const spellLevel = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(SPELL_LEVELS));
const slotSchema = v.union([
  v.strictObject({ character: characterId, level: spellLevel }),
  v.strictObject({ character: characterId, pact: v.literal(true) }),
]);

type Run = (c: Character, sheet: DerivedSheet) => HandlerResult;

/** `regained`: the charges rolled by hand for each item that gets back what its dice say; the table rolls the others. */
const restSchema = v.strictObject({ character: characterId, regained: v.optional(v.record(itemInstanceId, v.pipe(v.number(), v.integer(), v.minValue(0)))) });

/** On a character, or on a monster of the named fight: the DM's, as the fight is the table's. */
const conditionSchema = v.union([
  v.strictObject({ character: characterId, condition: contentId }),
  v.strictObject({ combat: combatId, combatant: combatantId, condition: contentId }),
]);
type Monster = Extract<Combatant, { kind: 'monster' }>;
const isMonster = (x: Monster | HandlerResult): x is Monster => 'kind' in x;

/** A monster of the named fight, as `addCondition` and `removeCondition` reach it. */
function monsterOf(state: CampaignState, a: { combat: string, combatant: string }): Monster | HandlerResult {
  const fight = fightOf(state, a.combat);
  if (!isFight(fight)) return fight;
  const m = own(fight.combatants, a.combatant);
  return m?.kind === 'monster' ? m : refuse('noCombatant');
}

export function countersOf(c: Character): PlayCounters {
  return {
    damage: c.hp.damage,
    temp: c.hp.temp,
    deathSaves: c.deathSaves,
    exhaustion: c.exhaustion,
    hitDiceUsed: c.hitDice.used,
    slotsUsed: c.slots.used,
    pactUsed: c.slots.pactUsed,
    resourcesUsed: Object.fromEntries(Object.entries(c.resources).map(([id, r]) => [id, r.used])),
  };
}

/** The difference of each counter as an `add`; a key missing on either side counts as zero. */
function deltas(base: Path, before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>, tail: string[] = []): Effect[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].toSorted();
  return keys.flatMap((key) => {
    const by = (own(after, key) ?? 0) - (own(before, key) ?? 0);
    return by === 0 ? [] : [add([...base, key, ...tail], by)];
  });
}

export function counterEffects(c: Character, before: PlayCounters, after: PlayCounters): Effect[] {
  const at = ['characters', c.id];
  // A resource never used has no record to count in; a rest only lowers the ones there are.
  const resources = Object.fromEntries(Object.entries(after.resourcesUsed).filter(([id]) => own(c.resources, id)));
  return [
    ...deltas([...at, 'hp'], { damage: before.damage, temp: before.temp }, { damage: after.damage, temp: after.temp }),
    ...deltas([...at, 'deathSaves'], before.deathSaves, after.deathSaves),
    ...deltas(at, { exhaustion: before.exhaustion }, { exhaustion: after.exhaustion }),
    ...deltas([...at, 'hitDice', 'used'], before.hitDiceUsed, after.hitDiceUsed),
    ...deltas([...at, 'slots', 'used'], before.slotsUsed, after.slotsUsed),
    ...deltas([...at, 'slots'], { pactUsed: before.pactUsed }, { pactUsed: after.pactUsed }),
    ...deltas([...at, 'resources'], before.resourcesUsed, resources, ['used']),
  ];
}

/** Where a slot is counted and how many there are. */
const slotOf = (a: v.InferOutput<typeof slotSchema>, c: Character, sheet: DerivedSheet): { path: Path, used: number, total: number } => {
  if ('pact' in a) return { path: ['characters', c.id, 'slots', 'pactUsed'], used: c.slots.pactUsed, total: sheet.pactSlots?.count ?? 0 };
  const key = String(a.level);
  return { path: ['characters', c.id, 'slots', 'used', key], used: own(c.slots.used, key) ?? 0, total: sheet.spellSlots[a.level - 1] ?? 0 };
};

type Limit = NonNullable<Handler['limit']>;

/** The sheet of a character as it plays: the hit point maximum with its bonus. */
export function playSheet(engine: RulesEngine, packs: RulesPacks, c: Character): DerivedSheet | null {
  const sheet = sheetOf(engine, packs, c);
  return sheet && { ...sheet, hitPoints: { ...sheet.hitPoints, max: sheet.hitPoints.max + c.hp.bonusMax } };
}

/** The highest a play counter of `sheet` may reach, by its path below the character. */
function limitOf(sheet: DerivedSheet, path: Path): number | null {
  const [field, key, sub] = path;
  if (field === 'hp' && key === 'damage') return sheet.hitPoints.max;
  if (field === 'deathSaves') return 3;
  if (field === 'exhaustion') return MAX_EXHAUSTION;
  if (field === 'inspiration') return MAX_INSPIRATION;
  if (field === 'hitDice' && key === 'used' && sub !== undefined) return own(sheet.hitPoints.hitDice, sub) ?? 0;
  if (field === 'slots' && key === 'used' && sub !== undefined) return sheet.spellSlots[Number(sub) - 1] ?? 0;
  if (field === 'slots' && key === 'pactUsed') return sheet.pactSlots?.count ?? 0;
  if (field === 'inventory' && sub === 'used') return sheet.resources.find((r) => r.item === key)?.max ?? null;
  if (field === 'resources' && (sub === 'used' || sub === 'held')) return savedUnder(sheet, key ?? '')?.max ?? null;
  return null;
}

/** The cap of a play counter, so an undo never takes it past its maximum. */
export function counterLimit(engine: RulesEngine, packs: RulesPacks): Limit {
  return (state, path) => {
    const c = path[0] === 'characters' && path[1] !== undefined ? own(state.characters, path[1]) : undefined;
    const sheet = c ? playSheet(engine, packs, c) : null;
    return sheet ? limitOf(sheet, path.slice(2)) : null;
  };
}

export function playHandlers(engine: RulesEngine, packs: RulesPacks, players: PlayerPacks): Readonly<Record<string, Handler>> {
  const rules = engine.play;
  const limit = counterLimit(engine, packs);
  const play = (resolve: Handler['resolve']): Handler => ({ category: 'play', version: 1, resolve, limit });

  /** The character and its derived sheet, or the refusal. */
  const withSheet = (state: CampaignState, id: string, run: Run): HandlerResult => {
    const c = own(state.characters, id);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    return sheet ? run(c, sheet) : refuse('badCharacter');
  };

  /** A change of the engine's rules, as effects. */
  const change = (state: CampaignState, id: string, next: (play: PlayCounters, sheet: DerivedSheet) => PlayCounters): HandlerResult =>
    withSheet(state, id, (c, sheet) => {
      const before = countersOf(c);
      return done(...counterEffects(c, before, next(before, sheet)));
    });

  const applyDamage: Handler['resolve'] = (state, args) => {
    const a = parseArgs(v.strictObject({ character: characterId, amount, critical: v.optional(v.boolean()) }), args);
    return withSheet(state, a.character, (c, sheet) => {
      const before = countersOf(c);
      const after = rules.damage(before, sheet, a.amount, a.critical ?? false);
      // At 0 hit points the character is unconscious, and no save keeps the concentration.
      const down = a.amount > 0 && after.damage >= sheet.hitPoints.max;
      const effects = counterEffects(c, before, after);
      return down ? { effects, follows: concentrationEnd(state, c) } : { effects, saves: concentrationDue(state, [{ target: { character: c.id }, amount: a.amount }]) };
    });
  };

  const heal: Handler['resolve'] = (state, args) => {
    const a = parseArgs(v.strictObject({ character: characterId, amount }), args);
    const c = own(state.characters, a.character);
    if (c && c.deathSaves.failures >= 3) return refuse('dead');
    return change(state, a.character, (p, sheet) => rules.heal(p, sheet, a.amount));
  };

  const setTempHp: Handler['resolve'] = (state, args) => {
    const a = parseArgs(v.strictObject({ character: characterId, amount }), args);
    return change(state, a.character, (p) => rules.tempHp(p, a.amount));
  };

  const setExhaustion: Handler['resolve'] = (state, args) => {
    const level = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_EXHAUSTION));
    const a = parseArgs(v.strictObject({ character: characterId, level }), args);
    return change(state, a.character, (p) => rules.setExhaustion(p, a.level));
  };

  const conditionKeys = (c: Character, id: string): string[] => keysFor(c.conditions, id, (key) => packs.resolve(key));

  const monsterKeys = (m: Monster, id: string): string[] => keysFor(m.conditions, id, (key) => packs.resolve(key));

  const addCondition: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(conditionSchema, args);
    const live = knownTo(packs, players, by)(a.condition, 'condition');
    if (live === null) return refuse('unknownContent');
    // Exhaustion has levels: `setExhaustion` keeps them, and a monster has none.
    if (live.endsWith('/exhaustion')) return refuse('exhaustionLevels');
    if ('combatant' in a) {
      const m = monsterOf(state, a);
      if (!isMonster(m)) return m;
      return monsterKeys(m, live).length > 0 ? done() : done(put(['combat', 'combatants', a.combatant, 'conditions', live], {}, undefined));
    }
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    if (conditionKeys(c, live).length > 0) return done();
    return { effects: [put(['characters', c.id, 'conditions', live], {}, undefined)], follows: packs.incapacitates(live) ? concentrationEnd(state, c) : [] };
  };

  const removeCondition: Handler['resolve'] = (state, args) => {
    const a = parseArgs(conditionSchema, args);
    if ('combatant' in a) {
      const m = monsterOf(state, a);
      if (!isMonster(m)) return m;
      return done(...monsterKeys(m, a.condition).map((key) => drop(['combat', 'combatants', a.combatant, 'conditions', key], m.conditions[key])));
    }
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    return done(...conditionKeys(c, a.condition).map((key) => drop(['characters', c.id, 'conditions', key], c.conditions[key])));
  };

  const spendSlot: Handler['resolve'] = (state, args) => {
    const a = parseArgs(slotSchema, args);
    return withSheet(state, a.character, (c, sheet) => {
      const slot = slotOf(a, c, sheet);
      return slot.used < slot.total ? done(add(slot.path, 1)) : refuse('noSlot');
    });
  };

  const restoreSlot: Handler['resolve'] = (state, args) => {
    const a = parseArgs(slotSchema, args);
    return withSheet(state, a.character, (c, sheet) => {
      const slot = slotOf(a, c, sheet);
      return slot.used > 0 ? done(add(slot.path, -1)) : done();
    });
  };

  const spendHitDie: Handler['resolve'] = (state, args, dice) => {
    const die = v.picklist(HIT_DICE);
    const roll = v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(12)));
    const a = parseArgs(v.strictObject({ character: characterId, die, roll }), args);
    const sides = Number(a.die.slice(1));
    if (a.roll !== undefined && a.roll > sides) return refuse('invalidArgs');
    return withSheet(state, a.character, (c, sheet) => {
      if ((own(c.hitDice.used, a.die) ?? 0) >= (own(sheet.hitPoints.hitDice, a.die) ?? 0)) return refuse('noHitDie');
      const rolled = a.roll ?? dice.roll(sides);
      const rolls: Roll[] = a.roll === undefined ? [{ expr: `1${a.die}`, results: [rolled], source: 'table' }] : [];
      const before = countersOf(c);
      return { effects: counterEffects(c, before, rules.spendHitDie(before, sheet, a.die, rolled)), rolls };
    });
  };

  /** A rest, with what ends at it, and the items the character made until then, whoever carries them; a long one also gives Heroic Inspiration where a feature says so. */
  const rest = (kind: 'shortRest' | 'longRest'): Handler['resolve'] => (state, args, dice) => {
    const a = parseArgs(restSchema, args);
    return withSheet(state, a.character, (c, sheet) => {
      const before = countersOf(c);
      const inspired = kind === 'longRest' && grantsInspiration(packs, sheet, 'longRest') ? gainInspiration(c) : [];
      const kept = Object.fromEntries(Object.entries(c.inventory).filter(([, item]) => !goesAt(item, c.id, kind)));
      const items = recharge(packs, { ...c, inventory: kept }, kind, a.regained ?? {}, dice);
      if ('reject' in items) return items;
      return { ...items, effects: [...counterEffects(c, before, rules[kind](before, sheet)), ...items.effects, ...emptied(c, sheet, kind), ...restDrops(c, kind), ...madeDrops(state, c, kind), ...inspired] };
    });
  };

  const deathSave = (c: Character, sheet: DerivedSheet, natural: number, bonus: number): HandlerResult => {
    const before = countersOf(c);
    return done(...counterEffects(c, before, rules.deathSave(before, sheet, natural, bonus)));
  };

  return {
    ...counterHandlers(packs, withSheet, limit),
    ...dyingHandlers(withSheet, deathSave, limit),
    applyDamage: play(applyDamage),
    heal: play(heal),
    setTempHp: play(setTempHp),
    setExhaustion: play(setExhaustion),
    ...inspirationHandlers(packs, (c) => playSheet(engine, packs, c), limit),
    addCondition: play(addCondition),
    removeCondition: play(removeCondition),
    spendSlot: play(spendSlot),
    restoreSlot: play(restoreSlot),
    spendHitDie: play(spendHitDie),
    shortRest: { ...play(rest('shortRest')), consequential: madeByAnother },
    longRest: { ...play(rest('longRest')), consequential: madeByAnother },
  };
}
