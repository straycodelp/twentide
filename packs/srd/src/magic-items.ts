// The numbers of the SRD's magic items that the vendor's data leave in the text: which weapon, armor or shield an item
// is, its bonuses, its charges, and a +1, +2 and +3 version of every weapon. What an item is and its bonus are read from its English
// text; what depends on a choice or a moment of the fight stays text.
import type { Draft } from './from-engine.ts';

type Entries = Readonly<Record<string, Draft>>;
type Facts = Readonly<Record<string, unknown>>;

const item = (slug: string): string => `srd52:item/${slug}`;
const property = (slug: string): string => `srd52:property/${slug}`;
const ac = (value: number, when?: string): Facts => ({ type: 'modifier', target: 'ac', value, ...(when === undefined ? {} : { when }) });

// --- what the text says ---------------------------------------------------------------------------------------------

/** `Weapon (Longsword)`, `Armor (Plate Armor)`: the first line of an item that is of one kind only. */
const ONE_KIND = /^(?:Weapon|Armor) \(([^,)]+)\)/;
/** A staff or a rod that is also a weapon. */
const WIELDED = /(?:can be wielded|functions) as a magic (\w+)/;
const WEAPON_BONUS = /\+(\d) bonus to attack rolls and damage rolls made with (?:this (?:magic )?weapon|it)\b/;
/** The bonus of an armor or a shield for as long as it is worn, not against some attacks only. */
const WORN_BONUS = /(?:While (?:wearing this armor|holding this Shield), you (?:gain|have) a \+(\d) bonus|You (?:gain|have) a \+(\d) bonus) to Armor Class(?:\.|, (?:and|in addition|you have)| while (?:wearing|you wear) this armor)/;

/** "has 7 charges", with how many come back each dawn: a number, dice, or all of them. */
const CHARGES = /\b(?:has|have|with) (\d+) charges\b/;
const REGAINED = /\bregains? (all|\d+(?:d\d+)?(?: \+ \d+)?) expended charges? daily at dawn/;

/** The charges of an item that dawn gives back; one that never gets them back, or not by the day, stays text. */
function charges(text: string): Facts[] {
  const max = CHARGES.exec(text)?.[1];
  const back = REGAINED.exec(text)?.[1];
  if (max === undefined || back === undefined) return [];
  return [{ type: 'uses', term: Number(max), recharge: 'long', ...(back === 'all' ? {} : { regains: back.replaceAll(' ', '') }) }];
}

const numberIn = (pattern: RegExp, text: string): number | undefined => {
  const found = pattern.exec(text)?.slice(1).find((group) => group !== undefined);
  return found === undefined ? undefined : Number(found);
};

// --- what the text says in words of its own ---------------------------------------------------------------------------

const radiant = { dice: '1d8', type: 'radiant' };

/** Where a weapon differs from the plain one it is of the kind of. */
const UNLIKE_THE_PLAIN: Readonly<Record<string, (weapon: Facts) => Facts>> = {
  [item('dwarven-thrower')]: (weapon) => ({
    ...weapon,
    properties: [property('thrown'), ...(weapon['properties'] as string[])],
    throwRange: { normal: 20, long: 60 },
  }),
  [item('sun-blade')]: (weapon) => ({
    ...weapon,
    damage: radiant,
    twoHandedDamage: { ...radiant, dice: '1d10' },
    properties: [property('finesse'), ...(weapon['properties'] as string[])],
    proficiency: [...(weapon['proficiency'] as string[]), 'weapon:shortswords'],
  }),
};

const FURTHER_EFFECTS: Readonly<Record<string, readonly Facts[]>> = {
  [item('armor-of-invulnerability')]: ['bludgeoning', 'piercing', 'slashing'].map((damage) => ({ type: 'defense', kind: 'resistance', damage })),
  [item('cloak-of-the-manta-ray')]: [{ type: 'movement', mode: 'swim', feet: 60 }],
  [item('gloves-of-thievery')]: [{ type: 'modifier', target: 'skill', skill: 'sleight-of-hand', value: 5 }],
};

// --- the items --------------------------------------------------------------------------------------------------------

const english = (draft: Draft): string => draft.text['en']?.['desc'] ?? '';
const isMagic = (draft: Draft): boolean => draft.kind === 'item' && draft.data['category'] === 'magic-items';

function withNumbers(id: string, draft: Draft, plainNamed: ReadonlyMap<string, string>, entries: Entries): Draft {
  const text = english(draft);
  const plainId = plainNamed.get((ONE_KIND.exec(text) ?? WIELDED.exec(text))?.[1] ?? '');
  const plain = plainId === undefined ? undefined : entries[plainId]?.data;
  const weapon = plain?.['weapon'] as Facts | undefined;
  const enhancement = weapon === undefined ? undefined : numberIn(WEAPON_BONUS, text);
  const armorBonus = text.startsWith('Armor (') ? numberIn(WORN_BONUS, text) : undefined;
  // An armor of any kind is worn beside the plain one it is made from, and counts with it.
  const worn = armorBonus === undefined ? [] : [ac(armorBonus, plain?.['armor'] === undefined ? 'wearingArmor' : undefined)];
  const effects = [...(draft.effects ?? []), ...worn, ...(FURTHER_EFFECTS[id] ?? []), ...charges(text)];
  return {
    ...draft,
    data: {
      ...draft.data,
      ...(plain?.['weight'] === undefined ? {} : { weight: plain['weight'] }),
      ...(plain?.['armor'] === undefined ? {} : { armor: plain['armor'] }),
      ...(weapon === undefined ? {} : { weapon: UNLIKE_THE_PLAIN[id]?.(weapon) ?? weapon, copyOf: plainId }),
      ...(enhancement === undefined ? {} : { enhancement }),
    },
    ...(effects.length === 0 ? {} : { effects }),
  };
}

/** The first line of a magic item's text says what it is: `Weapon (Any Simple or Martial)`. */
const ANY_WEAPON = /\([^)]*\)/;
const BONUSES = [1, 2, 3];

/** The +1, +2 and +3 versions of every weapon, with the text of the SRD's `Weapon +1`. */
function enhancedWeapons(weapons: readonly (readonly [string, Draft])[], entries: Entries): [string, Draft][] {
  return BONUSES.flatMap((enhancement) => {
    const any = entries[item(`weapon-${enhancement}`)];
    if (any === undefined) return [];
    return weapons.map(([plainId, plain]): [string, Draft] => {
      const textIn = (lang: string): Readonly<Record<string, string>> => {
        const name = plain.text[lang]?.['name'] ?? '';
        const shown = lang === 'it' ? name.toLowerCase() : name;
        return { name: `${name} +${enhancement}`, desc: (any.text[lang]?.['desc'] ?? '').replace(ANY_WEAPON, `(${shown})`) };
      };
      const { slot: _slot, ...magic } = any.data;
      return [
        `${plainId}-${enhancement}`,
        {
          kind: 'item',
          text: Object.fromEntries(Object.keys(any.text).map((lang) => [lang, textIn(lang)])),
          data: { ...magic, weight: plain.data['weight'], weapon: plain.data['weapon'], copyOf: plainId, enhancement },
        },
      ];
    });
  });
}

/** The entries with the numbers of the magic items, and those of the weapons with a bonus. */
export function withMagicItems(entries: Entries): Record<string, Draft> {
  const plain = Object.entries(entries).filter(([, e]) => e.kind === 'item' && !isMagic(e) && (e.data['weapon'] ?? e.data['armor']) !== undefined);
  const named = new Map(plain.map(([id, e]) => [e.text['en']?.['name'] ?? '', id]));
  const weapons = plain.filter(([, e]) => e.data['weapon'] !== undefined);
  const added = enhancedWeapons(weapons, entries);
  const taken = added.find(([id]) => id in entries);
  if (taken) throw new Error(`${taken[0]}: the SRD has an entry of this name`);
  return Object.fromEntries([...Object.entries(entries).map(([id, e]) => [id, isMagic(e) ? withNumbers(id, e, named, entries) : e] as const), ...added]);
}
