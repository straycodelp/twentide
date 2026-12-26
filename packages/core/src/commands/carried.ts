// A character outside its campaign: what an export file holds of it, and how one from a file is read. A file is
// outside data: it is converted to today's format, then checked whole.
import * as v from 'valibot';
import { MAX_EXPERIENCE } from '../rules/experience.ts';
import { COLOURS, PATTERNS, SECOND_COLOURS } from '../state/arms.ts';
import { migrateState, STATE_SCHEMA_VERSION } from '../state/migrations.ts';
import type { ActiveEffect, CampaignState, Character } from '../state/types.ts';
import { concentrationId, durationSchema, effectId, effectSource, integer, lastsSchema } from './active.ts';
import { abilities, abilityKey, characterId, contentId, freeText, name } from './args.ts';

/** What belongs to a campaign and stays there: who plays the character, when it was written, whether it is put away. */
export type CarriedCharacter = Omit<Character, 'owner' | 'npc' | 'rev' | 'archived'>;

/** As long as a character may be as JSON, so that the command that imports it fits in a message. */
export const MAX_CARRIED_LENGTH = 300_000;
const MAX_LEVEL = 20;
const MAX_DIE = 12;
const MAX_NUMBER = 1_000_000;

/** As far as the number of who gives an effect may go: a DM may force it. */
const MAX_GIVEN = 100;

const counter = integer(0, MAX_NUMBER);
const given = integer(-MAX_GIVEN, MAX_GIVEN);
const id = v.pipe(contentId, v.regex(/^[a-z0-9-]+:[a-z]+\/[a-z0-9-]+$/));
const ids = v.record(id, v.strictObject({}));
/** A key of a choice, a counter or a forced number: no bare name of an object's own, such as `__proto__`. */
const word = v.pipe(v.string(), v.maxLength(220), v.regex(/^[A-Za-z0-9][A-Za-z0-9:/._-]*$/));
const text = v.pipe(v.string(), v.maxLength(200));

const characterClass = v.pipe(
  v.strictObject({ class: id, subclass: v.nullable(id), levels: integer(1, MAX_LEVEL), hpRolls: v.array(integer(1, MAX_DIE)) }),
  v.check((c) => c.hpRolls.length === c.levels, 'one roll of hit points for each level'),
);

const item = v.strictObject({
  entry: id, shownAs: v.nullable(id), quantity: integer(1, MAX_NUMBER), charges: counter, used: counter, equipped: v.boolean(), attuned: v.boolean(),
  lasts: v.exactOptional(v.strictObject({ until: v.picklist(['shortRest', 'longRest']), of: characterId })),
});

/** Once detached, an effect names nobody but the character itself. */
const effect = v.strictObject({
  source: effectSource,
  cause: v.nullable(v.strictObject({ character: characterId })),
  addedBy: v.string(),
  group: effectId,
  concentration: v.nullable(concentrationId),
  duration: durationSchema,
  ends: v.null(),
  lasts: lastsSchema,
  given: v.exactOptional(
    v.nullable(
      v.strictObject({
        level: v.exactOptional(integer(0, MAX_LEVEL)),
        classLevels: v.exactOptional(v.record(id, integer(0, MAX_LEVEL))),
        proficiency: v.exactOptional(integer(-MAX_GIVEN, MAX_GIVEN)),
        modifiers: v.exactOptional(v.partial(v.strictObject({ str: given, dex: given, con: given, int: given, wis: given, cha: given }))),
      }),
    ),
  ),
});

const carried = v.strictObject({
  id: characterId,
  name,
  species: id,
  background: v.nullable(id),
  abilities,
  classes: v.pipe(v.array(characterClass), v.minLength(1), v.maxLength(MAX_LEVEL), v.check((all) => new Set(all.map((c) => c.class)).size === all.length, 'a class is there once')),
  choices: v.record(word, v.union([v.array(text), v.array(v.array(abilityKey))])),
  granted: v.record(id, v.strictObject({ note: v.exactOptional(v.pipe(v.string(), v.maxLength(500))) })),
  spells: v.record(id, v.strictObject({ cantrips: ids, known: ids, prepared: ids })),
  text: v.strictObject({ backstory: freeText, notes: freeText, appearance: freeText }),
  arms: v.strictObject({ colour: v.picklist(COLOURS), second: v.picklist(SECOND_COLOURS), pattern: v.picklist(PATTERNS) }),
  hp: v.strictObject({ damage: counter, temp: counter, bonusMax: integer(-MAX_NUMBER, MAX_NUMBER) }),
  deathSaves: v.strictObject({ successes: integer(0, 3), failures: integer(0, 3) }),
  hitDice: v.strictObject({ used: v.record(v.picklist(['d6', 'd8', 'd10', 'd12']), counter) }),
  exhaustion: integer(0, 6),
  conditions: v.record(id, v.strictObject({})),
  slots: v.strictObject({ used: v.record(v.pipe(v.string(), v.regex(/^[1-9]$/)), counter), pactUsed: counter }),
  resources: v.record(word, v.strictObject({ used: counter, held: v.exactOptional(counter) })),
  concentration: v.nullable(v.strictObject({ spell: id, id: concentrationId })),
  inspiration: integer(0, 1),
  experience: integer(0, MAX_EXPERIENCE),
  experienceLent: v.record(v.pipe(v.string(), v.regex(/^([2-9]|1\d|20)$/)), integer(1, MAX_EXPERIENCE)),
  forms: v.strictObject({ active: v.nullable(id) }),
  inventory: v.record(v.pipe(v.string(), v.regex(/^itm_[A-Za-z0-9_-]{4,40}$/)), item),
  coins: v.strictObject({ cp: counter, sp: counter, ep: counter, gp: counter, pp: counter }),
  effects: v.record(effectId, effect),
  overrides: v.record(word, v.strictObject({ value: integer(-MAX_NUMBER, MAX_NUMBER), computed: integer(-MAX_NUMBER, MAX_NUMBER), note: v.exactOptional(v.pipe(v.string(), v.maxLength(500))) })),
});

/**
 * An effect without what it names of its campaign: another creature, a fight, the concentration of someone else. Its
 * duration stays, and is no longer counted: it ends by hand, as outside a fight.
 */
function detachedEffect(c: Character, e: ActiveEffect): ActiveEffect {
  const own = e.cause !== null && 'character' in e.cause && e.cause.character === c.id;
  const held = e.concentration !== null && e.concentration === c.concentration?.id;
  return { ...e, cause: own ? e.cause : null, addedBy: '', concentration: held ? e.concentration : null, ends: null };
}

/** Items made until a rest, as made by the character `of`: who made them may not be where it goes, and they would never end. */
const madeBy = (inventory: Character['inventory'], of: string): Character['inventory'] =>
  Object.fromEntries(Object.entries(inventory).map(([key, i]) => [key, i.lasts === undefined ? i : { ...i, lasts: { ...i.lasts, of } }]));

/** The character as it leaves its campaign. */
export function detach(character: Character): CarriedCharacter {
  const { owner: _owner, npc: _npc, rev: _rev, archived: _archived, ...kept } = character;
  return {
    ...kept,
    inventory: madeBy(character.inventory, character.id),
    conditions: Object.fromEntries(Object.keys(character.conditions).map((condition) => [condition, {}])),
    effects: Object.fromEntries(Object.entries(character.effects).map(([key, e]) => [key, detachedEffect(character, e)])),
  };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A character of a file written in the state format `sv`, in today's; null when it is not one. */
export function readCarried(value: unknown, sv: number): CarriedCharacter | null {
  if (!isRecord(value) || !Number.isInteger(sv) || sv < 1 || sv > STATE_SCHEMA_VERSION) return null;
  if (!v.is(characterId, value['id']) || JSON.stringify(value).length > MAX_CARRIED_LENGTH) return null;
  const key = value['id'];
  const { characters } = migrateState({ characters: { [key]: value } } as unknown as CampaignState, sv);
  // The conversion gives the mark that a file does not carry.
  const { npc: _npc, ...found } = (characters[key] ?? {}) as Partial<Character>;
  const parsed = v.safeParse(carried, found);
  return parsed.success ? (parsed.output as CarriedCharacter) : null;
}

/**
 * The character under the id `to`. Its concentration and effects get ids made from it: the same character imported
 * twice must not end the other's effects with its own.
 */
export function renamed(c: CarriedCharacter, to: string, addedBy: string): CarriedCharacter {
  const stem = to.slice('chr_'.length).slice(-32);
  const concentration = c.concentration && { ...c.concentration, id: `con_${stem}` };
  const keys = Object.keys(c.effects).toSorted();
  const idOf = new Map(keys.map((key, i) => [key, `eff_${stem}_${i}`]));
  /** A casting is named by the first of its effects; here, by the first this character has. */
  const groupOf = (group: string): string => idOf.get(keys.find((key) => c.effects[key]?.group === group) ?? '') ?? group;
  const effects = Object.fromEntries(
    Object.entries(c.effects).map(([key, e]) => [
      idOf.get(key) ?? key,
      { ...e, addedBy, group: groupOf(e.group), cause: e.cause && { character: to }, concentration: e.concentration && (concentration?.id ?? null) },
    ]),
  );
  return { ...c, id: to, concentration, effects, inventory: madeBy(c.inventory, to) };
}
