// Preparing encounters. Launching one is `startCombat`, which names it.
import * as v from 'valibot';
import type { Handler } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import { encounterOf } from '../state/encounters.ts';
import { characterId, contentId, name, parseArgs } from './args.ts';
import { done, drop, own, put, refuse } from './effects.ts';

/** Monsters and characters of the DM's together: with the party, they must fit in one fight. */
export const MAX_ENCOUNTER_MONSTERS = 40;
export const MAX_MONSTER_COPIES = 20;

export const encounterId = v.pipe(v.string(), v.regex(/^enc_[A-Za-z0-9_-]{4,40}$/));

/** A monster's armor class or hit points; null when not known. Absent in a command of an older build. */
const monsterNumber = (min: number, max: number) => v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max))), null);
export const monsterAc = monsterNumber(0, 99);
export const monsterMaxHp = monsterNumber(1, 100_000);

/** What a command may say of how much the players see. */
export const entrantReveal = v.picklist(['hidden', 'name', 'band']);

const monsters = v.pipe(
  v.array(v.strictObject({
    name,
    monster: v.nullable(contentId),
    count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_MONSTER_COPIES)),
    ac: monsterAc,
    maxHp: monsterMaxHp,
    reveal: entrantReveal,
  })),
  v.maxLength(MAX_ENCOUNTER_MONSTERS),
);
/** Absent in a command of an older build. */
const characters = v.optional(
  v.pipe(
    v.array(v.strictObject({ character: characterId, reveal: entrantReveal })),
    v.maxLength(MAX_ENCOUNTER_MONSTERS),
    v.check((list) => new Set(list.map((c) => c.character)).size === list.length, 'a character named twice'),
  ),
  [],
);
const prepareSchema = v.pipe(
  v.strictObject({ encounter: encounterId, name, monsters, characters }),
  v.check((a) => a.monsters.reduce((sum, m) => sum + m.count, a.characters.length) <= MAX_ENCOUNTER_MONSTERS, 'too many for one fight'),
);
const removeSchema = v.strictObject({ encounter: encounterId });

/** The live id of a monster entry, or null when the packs hold no such monster. */
export function monsterEntry(packs: RulesPacks, id: string): string | null {
  const entry = packs.resolve(id);
  return entry?.includes(':monster/') ? entry : null;
}

const removeEncounter: Handler['resolve'] = (state, args) => {
  const a = parseArgs(removeSchema, args);
  const gone = own(state.world, a.encounter);
  return gone === undefined ? refuse('noEncounter') : done(drop(['world', a.encounter], gone));
};

export function encounterHandlers(packs: RulesPacks): Readonly<Record<string, Handler>> {
  /** Creates the encounter, or replaces it whole. */
  const prepareEncounter: Handler['resolve'] = (state, args) => {
    const a = parseArgs(prepareSchema, args);
    const resolved = a.monsters.map((m) => ({ ...m, monster: m.monster === null ? null : monsterEntry(packs, m.monster) }));
    if (resolved.some((m, i) => m.monster === null && a.monsters[i]?.monster !== null)) return refuse('unknownContent');
    if (a.characters.some((c) => own(state.characters, c.character) === undefined)) return refuse('noCharacter');
    const concluded = encounterOf(state, a.encounter)?.concluded;
    return done(put(['world', a.encounter], { name: a.name, monsters: resolved, characters: a.characters, ...(concluded ? { concluded } : {}) }, own(state.world, a.encounter)));
  };

  return {
    prepareEncounter: { category: 'world', version: 1, resolve: prepareEncounter },
    removeEncounter: { category: 'world', version: 1, resolve: removeEncounter },
  };
}
