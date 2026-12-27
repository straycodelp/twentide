// The effects of the content format: a near copy of the engine's, only those the format supports. What each does is in
// packs/FORMAT.md and, for the engine's part, in vendor/srd-rules-engine/src/data/schema.ts.
import * as v from 'valibot';
import { conditionSchema, type Condition } from './conditions.ts';
import { ability, contentId, damageType, dice, idOf, integer, isProficiency, level, rest, size, slug, strict, words } from './vocabulary.ts';

const MAX_PICKS = 100;
const MAX_FEET = 1000;
const MAX_COST = 9;
const maybe = v.optional;
const whole = v.pipe(v.number(), v.integer());
const feet = integer(0, MAX_FEET);

/** What the character wears or holds. */
const worn = v.picklist([
  'wearingArmor', 'heavyArmor', 'unarmored', 'noHeavyArmor', 'lightOrNoArmor', 'unarmoredNoShield', 'noShield', 'wearingShield', 'ranged', 'melee', 'dueling',
]);

const term = v.union(
  [
    v.number(),
    strict({ text: words }),
    strict({ of: v.picklist(['proficiency', 'level']) }),
    strict({ mod: ability }),
    strict({ score: ability }),
    strict({ classLevel: idOf('class') }),
    /** A column of the table of the class that gives the feature. */
    strict({ table: words }),
  ],
  'not a term of a number',
);

type Offers = (value: string) => boolean;
const within = (schema: v.GenericSchema<string, string>): Offers => (value) => v.is(schema, value);
const idWithin = (...kinds: string[]): Offers => within(idOf(...kinds));

/** What a character can hold: a choice of feats may offer a feature beside them (Blessed Warrior). */
const held = idWithin('trait', 'feature', 'feat', 'option');

/** What each kind of choice lists in `from`. */
const OFFERS: Readonly<Record<string, Offers>> = {
  proficiency: isProficiency,
  language: within(slug),
  spell: idWithin('spell'),
  trait: held,
  abilityBonus: within(ability),
  expertise: within(slug),
  feat: held,
  mastery: idWithin('item'),
  size: within(size),
  spellAbility: within(ability),
};

const choice = v.strictObject({
  type: v.literal('choice'),
  id: words,
  choose: integer(1, MAX_PICKS),
  grants: v.picklist(['proficiency', 'language', 'spell', 'trait', 'abilityBonus', 'expertise', 'feat', 'mastery', 'size', 'spellAbility']),
  from: v.array(v.string()),
  value: maybe(whole),
  free: maybe(v.boolean()),
  spellLevel: maybe(integer(0, 9)),
  spellUpTo: maybe(integer(0, 9)),
  spellClass: maybe(idOf('class')),
  spellClasses: maybe(v.array(idOf('class'))),
  ritual: maybe(v.boolean()),
  atWill: maybe(v.boolean()),
  rest: maybe(rest),
  countsAsKnown: maybe(v.boolean()),
  chooseBy: maybe(words),
  featCategory: maybe(slug),
});

const uses = v.strictObject({
  type: v.literal('uses'),
  term,
  /** Absent only on a reserve, whose own entry says it. */
  recharge: maybe(rest),
  minLevel: maybe(level),
  pool: maybe(v.boolean()),
  reserve: maybe(idOf('reserve')),
  min: maybe(whole),
  shortRegain: maybe(integer(1, MAX_PICKS)),
  /** What a long rest gives back to an item, when it is not all of its charges. */
  regains: maybe(dice),
  /** The counter starts empty and is filled in play. */
  fills: maybe(v.literal('play')),
  /** The feature whose modes a counter filled in play lives with. */
  livesWith: maybe(contentId),
  /** The spells one use casts without a slot. */
  casts: maybe(v.pipe(v.array(idOf('spell')), v.minLength(1), v.maxLength(MAX_PICKS))),
});

const spends = v.strictObject({
  type: v.literal('spends'),
  pool: maybe(v.picklist(['focus', 'channelDivinity', 'bardicInspiration', 'sorceryPoints', 'wildShape'])),
  reserve: maybe(idOf('reserve')),
  entry: maybe(contentId),
  cost: maybe(integer(1, MAX_COST)),
  own: maybe(v.picklist(['first', 'too'])),
});

const plainSchema = v.variant('type', [
  choice,
  uses,
  spends,
  v.strictObject({ type: v.literal('flag'), id: slug }),
  v.strictObject({ type: v.literal('spellAbility'), ability }),
  v.strictObject({ type: v.literal('abilityBonus'), ability, value: whole, max: maybe(whole) }),
  v.strictObject({ type: v.literal('proficiency'), category: v.picklist(['skill', 'save', 'weapon', 'armor', 'tool', 'language']), target: slug, orExpertise: maybe(v.boolean()) }),
  v.strictObject({ type: v.literal('trait'), id: idOf('trait', 'feature', 'feat', 'option'), minLevel: maybe(level) }),
  v.strictObject({ type: v.literal('grantSpell'), spell: idOf('spell'), minLevel: maybe(level), free: maybe(v.boolean()), rest: maybe(rest), atWill: maybe(v.boolean()) }),
  v.strictObject({
    type: v.literal('spellList'),
    spells: v.array(idOf('spell')),
    classes: maybe(v.array(idOf('class'))),
    fromClasses: maybe(v.array(idOf('class'))),
    noCantrips: maybe(v.boolean()),
  }),
  v.strictObject({ type: v.literal('spellbookSchool'), school: slug, count: integer(1, MAX_PICKS), level: maybe(level) }),
  v.strictObject({ type: v.literal('unarmedStrike'), dice, damageType }),
  v.strictObject({ type: v.literal('spellDamage'), plus: ability, spell: maybe(idOf('spell')), school: maybe(slug), damageType: maybe(damageType), once: maybe(v.boolean()) }),
  v.strictObject({ type: v.literal('spellHealing'), plusSlotLevel: maybe(whole), maxDice: maybe(v.boolean()), selfPlusSlotLevel: maybe(whole) }),
  v.strictObject({ type: v.literal('extraDamage'), damageType, steps: v.array(strict({ minLevel: level, dice })), note: v.picklist(['oncePerTurn']) }),
  v.strictObject({
    type: v.literal('modifier'),
    target: v.picklist(['ac', 'speed', 'initiative', 'attack', 'damage', 'hpPerLevel', 'hp', 'save', 'skill', 'spellAttack', 'spellDc']),
    value: whole,
    plus: maybe(v.union([ability, v.literal('proficiency')])),
    skill: maybe(slug),
    when: maybe(worn),
    minLevel: maybe(level),
    min: maybe(whole),
  }),
  v.strictObject({ type: v.literal('movement'), mode: v.picklist(['climb', 'swim', 'fly', 'burrow']), feet: v.union([feet, v.literal('walk')]), when: maybe(worn) }),
  v.strictObject({ type: v.literal('sense'), sense: v.picklist(['darkvision', 'blindsight', 'tremorsense', 'truesight']), range: feet, when: maybe(worn) }),
  v.strictObject({ type: v.literal('attunementMax'), value: integer(3, MAX_PICKS) }),
  v.strictObject({ type: v.literal('carryingCapacity'), value: integer(2, 8) }),
  v.strictObject({ type: v.literal('abilityFloor'), ability, value: whole }),
  v.strictObject({ type: v.literal('armorClassFloor'), value: integer(1, MAX_PICKS) }),
  v.strictObject({ type: v.literal('rollDie'), die: integer(2, 100), on: v.pipe(v.array(v.picklist(['check', 'attack', 'save'])), v.minLength(1)), once: maybe(v.boolean()) }),
  v.strictObject({ type: v.literal('speedMultiplier'), value: integer(2, 4) }),
  v.strictObject({ type: v.literal('defense'), kind: v.picklist(['resistance', 'immunity', 'vulnerability']), damage: damageType, when: maybe(worn) }),
  v.strictObject({
    type: v.literal('damageReduction'),
    value: integer(0, MAX_FEET),
    plus: maybe(v.literal('proficiency')),
    damage: maybe(v.array(damageType)),
    when: maybe(worn),
    note: maybe(words),
  }),
  v.strictObject({ type: v.literal('halfProficiency'), round: v.picklist(['down', 'up']), abilities: maybe(v.array(ability)), skillsOnly: maybe(v.boolean()) }),
  v.strictObject({ type: v.literal('unarmoredDefense'), base: whole, add: v.array(ability), shield: v.boolean(), noDex: maybe(v.boolean()) }),
  v.strictObject({ type: v.literal('featureValue'), name: words, term, minLevel: maybe(level), bonus: maybe(words) }),
  v.strictObject({ type: v.literal('conditionImmunity'), condition: slug }),
  v.strictObject({ type: v.literal('extraAttack'), attacks: integer(2, 8), minLevel: maybe(level) }),
  v.strictObject({ type: v.literal('selfHeal'), dice: maybe(dice), perLevel: maybe(whole), martialArts: maybe(v.boolean()), plus: maybe(ability), minimum: maybe(whole) }),
  v.strictObject({ type: v.literal('checkBoost'), dice, spends: contentId }),
  v.strictObject({ type: v.literal('critRange'), min: integer(2, 20) }),
  v.strictObject({ type: v.literal('d20Floor'), value: integer(2, 20), on: v.literal('proficientSkills') }),
  v.strictObject({ type: v.literal('rollAdvantage'), on: v.picklist(['initiative', 'skill']), skill: maybe(slug) }),
]);

/** The fields of each type of effect but `when`. */
export const EFFECT_FIELDS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(plainSchema.options.map((o) => [o.entries.type.literal, Object.keys(o.entries)]));

export type PlainEffect = v.InferOutput<typeof plainSchema>;
export interface WhenEffect {
  readonly type: 'when';
  readonly requires: Condition;
  readonly effects: readonly Effect[];
}
export type Effect = PlainEffect | WhenEffect;

/** What the shape alone cannot say of an effect. */
function contradiction(e: PlainEffect): string | null {
  switch (e.type) {
    case 'choice': {
      const wrong = e.from.find((value) => !OFFERS[e.grants]?.(value));
      return wrong === undefined ? null : `from: ${wrong} is nothing a ${e.grants} choice offers`;
    }
    case 'uses':
      if (e.reserve === undefined && e.recharge === undefined) return 'recharge: missing';
      if (e.reserve !== undefined && (e.recharge ?? e.fills ?? e.livesWith ?? e.shortRegain ?? e.regains) !== undefined) return 'reserve: its own entry says how it comes back';
      if (e.regains !== undefined && (e.recharge !== 'long' || e.fills !== undefined)) return "regains: is for a counter that comes back on a 'long' rest";
      return e.livesWith !== undefined && e.fills === undefined ? "livesWith: is for a counter that fills in 'play'" : null;
    case 'spends':
      return [e.pool, e.reserve, e.entry].filter((x) => x !== undefined).length === 1 ? null : 'exactly one of pool, reserve and entry';
    case 'proficiency':
      return e.orExpertise === undefined || e.category === 'skill' ? null : 'orExpertise: is for a skill';
    case 'rollAdvantage':
      return e.skill === undefined || e.on === 'skill' ? null : "skill: is for an advantage on a 'skill'";
    default:
      return null;
  }
}

const plainChecked = v.pipe(
  plainSchema,
  v.rawCheck(({ dataset, addIssue }) => {
    const message = dataset.typed ? contradiction(dataset.value) : null;
    if (message !== null) addIssue({ message });
  }),
);

const whenSchema: v.GenericSchema<WhenEffect> = v.strictObject({
  type: v.literal('when'),
  requires: conditionSchema,
  effects: v.pipe(v.array(v.lazy(() => effectSchema)), v.minLength(1)),
});

const isWhen = (input: unknown): boolean => typeof input === 'object' && input !== null && (input as { type?: unknown }).type === 'when';

export const effectSchema: v.GenericSchema<Effect> = v.lazy((input) => (isWhen(input) ? whenSchema : plainChecked) as v.GenericSchema<Effect>);

/** Every effect in `effects`, those inside a `when` included. */
export const effectsIn = (effects: readonly Effect[]): Effect[] => effects.flatMap((e) => (e.type === 'when' ? [e, ...effectsIn(e.effects)] : [e]));
