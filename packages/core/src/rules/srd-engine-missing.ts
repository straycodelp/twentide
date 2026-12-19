// A class the engine has no entry for: its pack is gone, or has no rules. Its levels were rolled and stay in the saved
// character, so the engine gets an empty class in its place, or the character would have no hit points.
import type { PackIndex } from 'srd-rules-engine';
import type { RulesCharacter, RulesPacks } from './types.ts';

interface StandIn {
  readonly id: string;
  readonly hitDie: number;
  /** Whether a pack says the hit die; one taken from the rolls is not shown. */
  readonly known: boolean;
  readonly levels: number;
}

export interface Completed {
  readonly index: PackIndex;
  readonly standIns: readonly StandIn[];
}

type IndexEntry = NonNullable<ReturnType<PackIndex['get']>>;

const emptyClass = ({ id, hitDie }: StandIn): IndexEntry => ({
  id,
  kind: 'class',
  effects: [],
  data: { hitDie, multiclassing: { prerequisites: [], proficiencies: [] }, levels: [] },
});

/** The index with an empty class for each class of `character` it lacks; the same index when it lacks none. */
export function withMissingClasses(character: RulesCharacter, packs: RulesPacks, index: PackIndex): Completed {
  const standIns = character.classes
    .filter((cl) => !index.has(cl.class))
    .map((cl): StandIn => {
      const die = packs.hitDie(cl.class);
      // The engine counts the whole die at the character's first level, which is what the first roll holds.
      return { id: cl.class, hitDie: die ?? cl.hpRolls[0] ?? 1, known: die !== null, levels: cl.levels };
    });
  return standIns.length === 0 ? { index, standIns } : { index: new Map([...index, ...standIns.map((s) => [s.id, emptyClass(s)] as const)]), standIns };
}

/** The hit dice without those of the classes whose die no pack says. */
export function knownHitDice(hitDice: Readonly<Record<string, number>>, standIns: readonly StandIn[]): Record<string, number> {
  const hidden = (die: string): number => standIns.filter((s) => !s.known && `d${s.hitDie}` === die).reduce((sum, s) => sum + s.levels, 0);
  return Object.fromEntries(Object.entries(hitDice).flatMap(([die, n]) => (n > hidden(die) ? [[die, n - hidden(die)]] : [])));
}

/** The warning for each class no pack has: the engine, given an empty one, says nothing. */
export const missingClassWarnings = (packs: RulesPacks, standIns: readonly StandIn[]): { code: string, params: { id: string } }[] =>
  standIns.flatMap((s) => (packs.resolve(s.id) === null ? [{ code: 'unknownEntry', params: { id: s.id } }] : []));
