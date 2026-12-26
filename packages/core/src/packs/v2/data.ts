// The facts of each kind of entry, strictly: a field no schema has is a mistake.
import * as v from 'valibot';
import { describeIssues, plainRecord } from '../schema.ts';
import { conditionSchema } from './conditions.ts';
import { monsterFields } from './monster.ts';
import { ability, contentId, damageType, dice, idOf, integer, level, proficiency, rest, size, slug, strict, words } from './vocabulary.ts';

const maybe = v.optional;
const MAX = 1_000_000;
const natural = integer(0, MAX);
const amount = v.pipe(v.number(), v.minValue(0));
const activation = v.picklist(['action', 'bonus', 'reaction']);

/** What starting equipment lets one pick from, alone or joined (`artisans-tools+musical-instruments`). */
const PICKED_FROM = [
  'artisans-tools', 'gaming-sets', 'musical-instruments', 'holy-symbols', 'arcane-foci', 'druidic-foci',
  'simple-weapons', 'martial-weapons', 'simple-melee-weapons', 'martial-melee-weapons',
];
const pickedFrom = v.pipe(v.string(), v.check((names) => names.split('+').every((name) => PICKED_FROM.includes(name)), 'not a category of equipment'));

const equipment = v.union(
  [strict({ item: idOf('item'), quantity: natural }), strict({ category: pickedFrom, count: natural }), strict({ gold: natural })],
  'not a piece of starting equipment',
);
const startingChoices = v.array(strict({ options: v.array(strict({ items: v.array(equipment) })) }));

const minimum = v.array(strict({ ability, minimum: natural }));

const classFields = {
  hitDie: v.picklist([6, 8, 10, 12]),
  primaryAbility: v.array(ability),
  startingChoices,
  multiclassing: strict({
    prerequisites: minimum,
    prerequisiteOptions: maybe(strict({ choose: natural, from: minimum })),
    proficiencies: v.array(proficiency),
    proficiencyChoices: maybe(v.array(strict({ choose: natural, from: v.array(proficiency) }))),
  }),
  spellcasting: maybe(
    strict({
      ability,
      startsAtLevel: level,
      /** Pact Magic: slots all of one level, that a short rest gives back. */
      pact: maybe(v.literal(true)),
      // What each type needs to be counted: without it the engine can derive no character of the class.
      preparation: v.variant('type', [
        v.strictObject({ type: v.literal('known') }),
        v.strictObject({ type: v.literal('prepared'), levelDivisor: level, fromTable: maybe(v.boolean()) }),
        v.strictObject({ type: v.literal('spellbook'), initial: natural, perLevel: natural, fromTable: maybe(v.boolean()) }),
      ]),
    }),
  ),
  levels: v.array(
    strict({
      level,
      abilityScoreImprovements: natural,
      features: v.array(idOf('feature')),
      cantripsKnown: maybe(natural),
      spellsKnown: maybe(natural),
      spellSlots: maybe(v.pipe(v.array(natural), v.maxLength(9))),
      /** The columns of the class's own table, by name. */
      classSpecific: plainRecord(words, v.union([v.number(), v.boolean(), strict({ diceCount: natural, diceValue: natural })], 'not a value of the table')),
    }),
  ),
};

/** What a subclass gives a class that casts no spells of its own. */
const subclassCasting = strict({
  ability,
  /** The class whose spells it picks from. */
  list: idOf('class'),
  /** The schools the spells known come from; without it, any. */
  schools: maybe(v.pipe(v.array(slug), v.minLength(1))),
  startsAtLevel: level,
  /** How its levels count for the slots of a character of several classes. */
  kind: v.picklist(['full', 'half', 'third', 'pact']),
});

const byLevel = plainRecord(v.pipe(v.string(), v.regex(/^\d{1,2}$/, 'not a level')), dice);
const attacksByLevel = plainRecord(v.pipe(v.string(), v.regex(/^\d{1,2}$/, 'not a level')), integer(1, 20));
const healing = v.pipe(v.string(), v.regex(/^\d+d\d+( \+ MOD)?$/, 'not a healing roll (`2d8 + MOD`)'));
const damage = v.array(strict({ damageType: strict({ index: damageType }), damageAtSlotLevel: maybe(byLevel), damageAtCharacterLevel: maybe(byLevel) }));
const areaOfEffect = strict({ size: natural, type: v.picklist(['sphere', 'cube', 'emanation', 'line', 'cone', 'cylinder']) });
const saveType = strict({ index: ability });

const spellFields = {
  level: maybe(integer(0, 9)),
  school: maybe(slug),
  classes: maybe(v.array(idOf('class'))),
  ritual: maybe(v.boolean()),
  concentration: maybe(v.boolean()),
  components: maybe(v.array(v.picklist(['V', 'S', 'M']))),
  attackType: maybe(v.picklist(['ranged', 'melee'])),
  /** Each with its own roll, where the spell makes more than one: how many, by the level of the slot or of the character. */
  attacksAtSlotLevel: maybe(attacksByLevel),
  attacksAtCharacterLevel: maybe(attacksByLevel),
  /** With no roll to hit: how many times the damage strikes, by the level of the slot. */
  hitsAtSlotLevel: maybe(attacksByLevel),
  damage: maybe(damage),
  dc: maybe(strict({ dcType: saveType, dcSuccess: v.picklist(['none', 'half', 'other']) })),
  areaOfEffect: maybe(areaOfEffect),
  healAtSlotLevel: maybe(plainRecord(v.pipe(v.string(), v.regex(/^[1-9]$/, 'not a slot level')), healing)),
};

const weaponDamage = strict({ dice, type: damageType });
const weapon = strict({
  category: v.picklist(['simple', 'martial']),
  kind: v.picklist(['melee', 'ranged']),
  damage: weaponDamage,
  twoHandedDamage: maybe(weaponDamage),
  properties: v.array(idOf('property')),
  mastery: maybe(idOf('property')),
  proficiency: v.array(proficiency),
  range: strict({ normal: natural, long: maybe(natural) }),
  throwRange: maybe(strict({ normal: natural, long: natural })),
});
const armor = strict({
  category: v.picklist(['light', 'medium', 'heavy', 'shield']),
  base: natural,
  dexBonus: v.boolean(),
  maxDexBonus: maybe(natural),
  proficiency: v.array(proficiency),
  stealthDisadvantage: v.boolean(),
  strengthMinimum: natural,
});
const vehicle = strict({
  category: slug,
  armorClass: maybe(natural),
  hitPoints: maybe(natural),
  damageThreshold: maybe(natural),
  crew: maybe(natural),
  passengers: maybe(natural),
  cargo: maybe(words),
  speed: maybe(strict({ amount, unit: v.literal('mph') })),
});

const itemFields = {
  category: maybe(v.picklist(['adventuring-gear', 'magic-items', 'mounts-and-vehicles', 'tools', 'weapon', 'armor'])),
  cost: maybe(strict({ amount, unit: v.picklist(['cp', 'sp', 'gp']) })),
  weight: maybe(amount),
  attunement: maybe(v.boolean()),
  /** What a magic weapon adds to its own attack and damage rolls. */
  enhancement: maybe(integer(1, 3)),
  /** The plain weapon it is a version of: who has mastered that one has mastered this. */
  copyOf: maybe(idOf('item')),
  rarity: maybe(v.picklist(['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact'])),
  slot: maybe(v.picklist(['body', 'oneHand', 'twoHands', 'neck', 'shield', 'waist', 'feet', 'arms', 'shoulders', 'head', 'hands', 'ring'])),
  gear: maybe(strict({ category: slug, bundleSize: maybe(natural), contents: maybe(v.array(strict({ item: idOf('item'), quantity: natural }))) })),
  tool: maybe(strict({ category: slug })),
  poison: maybe(strict({ delivery: v.picklist(['ingested', 'inhaled', 'contact', 'injury']) })),
  vehicle: maybe(vehicle),
  weapon: maybe(weapon),
  armor: maybe(armor),
};

const FIELDS = {
  ability: {},
  alignment: {},
  background: { abilityScores: maybe(v.array(ability)), startingChoices: maybe(startingChoices) },
  class: classFields,
  condition: { incapacitates: maybe(v.literal(true)) },
  feat: {
    category: v.picklist(['origin', 'general', 'fighting-style', 'epic-boon']),
    requires: maybe(conditionSchema),
    builtIn: maybe(v.boolean()),
    featureNamed: maybe(words),
    variantOf: maybe(idOf('feat')),
  },
  feature: {
    level: maybe(level),
    class: maybe(idOf('class')),
    subclass: maybe(idOf('subclass')),
    activation: maybe(activation),
    requires: maybe(conditionSchema),
    replaces: maybe(v.array(idOf('feature'))),
  },
  item: itemFields,
  language: { type: v.picklist(['standard', 'exotic', 'secret']) },
  monster: monsterFields,
  option: {},
  proficiency: { category: v.picklist(['skill', 'save', 'weapon', 'armor', 'tool']), target: slug },
  property: { mastery: maybe(v.boolean()) },
  reserve: {
    recharge: rest,
    fills: maybe(v.picklist(['rest', 'play'])),
    /** The feature whose modes a reserve filled in play lives with. */
    livesWith: maybe(contentId),
  },
  school: {},
  skill: { ability },
  species: { size: maybe(size), speed: natural },
  spell: spellFields,
  subclass: {
    levels: v.array(
      strict({ level, features: v.array(idOf('feature')), cantripsKnown: maybe(natural), spellsKnown: maybe(natural), spellSlots: maybe(v.pipe(v.array(natural), v.maxLength(9))) }),
    ),
    spellcasting: maybe(subclassCasting),
    spells: v.array(strict({ classLevel: level, spell: idOf('spell') })),
    expanded: v.array(idOf('spell')),
  },
  subspecies: {},
  trait: {
    class: maybe(idOf('class')),
    activation: maybe(activation),
    traitSpecific: maybe(
      strict({ breathWeapon: strict({ areaOfEffect, damage, dc: strict({ dcType: saveType, successType: v.picklist(['none', 'half']) }) }) }),
    ),
  },
} satisfies Readonly<Record<string, v.ObjectEntries>>;

/** The kinds that have facts; the others are only text. */
export const DATA_KINDS: readonly string[] = Object.keys(FIELDS);
export const TEXT_KINDS: readonly string[] = ['deity', 'damage', 'component', 'resource', 'rule', 'sound', 'scene'];

/** The fields of each kind, by name. */
export const DATA_FIELDS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(Object.entries(FIELDS).map(([kind, fields]) => [kind, Object.keys(fields)]));

const fieldsOf = Object.entries(FIELDS) as [string, v.ObjectEntries][];
const whole = new Map<string, v.GenericSchema>(fieldsOf.map(([kind, fields]) => [kind, v.strictObject(fields)]));
const part = new Map<string, v.GenericSchema>(fieldsOf.map(([kind, fields]) => [kind, v.partial(v.strictObject(fields))]));

interface SlotRow {
  readonly level: number;
  readonly cantripsKnown?: number;
  readonly spellsKnown?: number;
  readonly spellSlots?: readonly number[];
}

const PACT = 'data.levels: with Pact Magic the slots of a level are all of one spell level';
const mixed = (rows: readonly SlotRow[]): boolean => rows.some((r) => (r.spellSlots ?? []).filter((n) => n > 0).length > 1);

/** What a class or a subclass says of its spells that does not agree. A row of a subclass counts until the next one. */
function castingProblems(kind: string, data: Readonly<Record<string, unknown>>): string[] {
  const rows = data['levels'] as readonly SlotRow[];
  if (kind === 'class') return (data['spellcasting'] as { readonly pact?: true } | undefined)?.pact === true && mixed(rows) ? [PACT] : [];
  const casting = data['spellcasting'] as { readonly startsAtLevel: number, readonly kind: string } | undefined;
  const counted = rows.filter((r) => r.spellSlots !== undefined || r.spellsKnown !== undefined || r.cantripsKnown !== undefined);
  if (casting === undefined) return counted.length > 0 ? ['data.levels: spellSlots, spellsKnown and cantripsKnown are for a subclass with spellcasting'] : [];
  return [
    ...(rows.some((r) => r.level <= casting.startsAtLevel && r.spellSlots?.some((n) => n > 0)) ? [] : [`data.levels: no spellSlots at level ${casting.startsAtLevel}, where the spellcasting starts`]),
    ...(counted.some((r) => r.spellSlots === undefined || r.spellsKnown === undefined) ? ['data.levels: a row that changes the spells gives both spellSlots and spellsKnown'] : []),
    ...(casting.kind === 'pact' && mixed(rows) ? [PACT] : []),
  ];
}

/** What is wrong in the facts of an entry; `partial` for those an extension adds, which need not be all of them. */
export function dataProblems(kind: string, data: Readonly<Record<string, unknown>>, partial = false): string[] {
  const schema = (partial ? part : whole).get(kind);
  if (!schema) return [`data: a ${kind} has none`];
  const result = v.safeParse(schema, data);
  if (!result.success) return describeIssues(result.issues).map((problem) => `data.${problem}`);
  if (kind === 'reserve' && !partial && data['livesWith'] !== undefined && data['fills'] !== 'play') return ["data.livesWith: is for a reserve that fills in 'play'"];
  if (kind === 'item' && !partial && data['weapon'] === undefined) {
    const misplaced = ['enhancement', 'copyOf'].filter((field) => data[field] !== undefined);
    if (misplaced.length > 0) return misplaced.map((field) => `data.${field}: is for a weapon`);
  }
  if (!partial && (kind === 'class' || kind === 'subclass')) return castingProblems(kind, data);
  // The engine does not see a weapon or an armor without these.
  const worn = kind === 'item' && !partial && (data['weapon'] !== undefined || data['armor'] !== undefined);
  return worn ? ['category', 'cost'].filter((field) => data[field] === undefined).map((field) => `data.${field}: a weapon or an armor needs it`) : [];
}
