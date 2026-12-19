// A monster's stat block. Ours alone: the engine computes none for us. Every action has a key that does not change once
// published, and names its texts (`actions.<key>.desc`).
import * as v from 'valibot';
import { ability, damageType, dice, idOf, integer, rest, size, slug, strict, words } from './vocabulary.ts';

const maybe = v.optional;
const MAX = 10_000_000;
const natural = integer(0, MAX);
const bonus = integer(-20, 50);

const usage = v.union(
  [
    strict({ type: v.literal('per day'), times: natural, timesInLair: maybe(natural) }),
    strict({ type: v.literal('recharge on roll'), dice, minValue: natural }),
    strict({ type: v.literal('recharge after rest'), restTypes: v.array(rest), times: maybe(natural) }),
    strict({ type: v.literal('at will') }),
  ],
  'not a usage',
);

const spellcasting = strict({
  ability,
  componentsRequired: v.array(v.picklist(['V', 'S', 'M'])),
  dc: maybe(natural),
  modifier: maybe(bonus),
  spells: v.array(strict({ level: integer(0, 9), spell: idOf('spell'), usage: maybe(usage) })),
});

const action = {
  key: slug,
  attackBonus: maybe(bonus),
  damage: maybe(v.array(strict({ dice, type: damageType }))),
  dc: maybe(strict({ ability, onSave: v.picklist(['none', 'half']), value: maybe(natural) })),
  usage: maybe(usage),
  spellcasting: maybe(spellcasting),
};

/** `action` is a key of `actions`, `name` what is no action of its own. A count may be in words ("Number of Heads"). */
const multiattack = strict({
  action: maybe(slug),
  name: maybe(words),
  count: v.union([integer(1, 20), v.pipe(v.string(), v.regex(/^\D+$/))], 'a number, or words'),
});

const list = v.array(strict(action));

/** The lists of actions of a monster: the first part of the keys of their texts. */
export const ACTION_LISTS = ['special', 'actions', 'bonusActions', 'reactions', 'legendary'] as const;

export const monsterFields = {
  type: words,
  size: v.union([size, v.literal('medium or small')]),
  swarm: maybe(size),
  armorClass: v.array(strict({ value: natural, armor: maybe(v.array(idOf('item'))) })),
  hitPoints: natural,
  hitDice: dice,
  hitPointsRoll: words,
  speed: strict({ walk: natural, climb: maybe(natural), swim: maybe(natural), fly: maybe(natural), burrow: maybe(natural), hover: maybe(v.boolean()) }),
  abilities: strict({ str: natural, dex: natural, con: natural, int: natural, wis: natural, cha: natural }),
  saves: maybe(strict({ str: maybe(bonus), dex: maybe(bonus), con: maybe(bonus), int: maybe(bonus), wis: maybe(bonus), cha: maybe(bonus) })),
  skills: maybe(v.record(slug, bonus)),
  senses: strict({ darkvision: maybe(natural), blindsight: maybe(natural), tremorsense: maybe(natural), truesight: maybe(natural) }),
  passivePerception: natural,
  challenge: v.pipe(v.number(), v.minValue(0)),
  xp: natural,
  proficiencyBonus: natural,
  /** Absent means not known, never zero. */
  initiative: maybe(strict({ bonus, score: natural })),
  legendaryUses: maybe(strict({ uses: natural, inLair: maybe(natural) })),
  conditionImmunities: v.array(slug),
  damageImmunities: maybe(v.array(damageType)),
  damageResistances: maybe(v.array(damageType)),
  damageVulnerabilities: maybe(v.array(damageType)),
  forms: maybe(v.array(idOf('monster'))),
  special: maybe(list),
  actions: maybe(v.array(strict({ ...action, multiattack: maybe(v.array(multiattack)) }))),
  bonusActions: maybe(list),
  reactions: maybe(list),
  legendary: maybe(list),
};

interface Keyed {
  readonly key: string;
  readonly multiattack?: readonly { readonly action?: string | undefined }[] | undefined;
}

const keyedOf = (data: Readonly<Record<string, unknown>>, name: string): readonly Keyed[] => (data[name] as readonly Keyed[] | undefined) ?? [];

/** Keys given twice, and names of actions or of their texts that the monster does not have. `data` fits the schema. */
export function actionProblems(data: Readonly<Record<string, unknown>>, textKeys: readonly string[]): string[] {
  const keys = new Map(ACTION_LISTS.map((name) => [name as string, keyedOf(data, name).map((a) => a.key)] as const));
  const twice = [...keys].flatMap(([name, own]) => own.filter((key, i) => own.indexOf(key) !== i).map((key) => `${name}: two actions have the key ${key}`));
  const counted = keyedOf(data, 'actions')
    .flatMap((a) => a.multiattack ?? [])
    .flatMap((m) => (m.action === undefined || keys.get('actions')?.includes(m.action) ? [] : [`multiattack: no action has the key ${m.action}`]));
  const texts = textKeys.flatMap((text) => {
    const [name = '', key = ''] = text.split('.');
    const own = keys.get(name);
    return own === undefined || own.includes(key) ? [] : [`text ${text}: no action has the key ${key}`];
  });
  return [...twice, ...counted, ...texts];
}
