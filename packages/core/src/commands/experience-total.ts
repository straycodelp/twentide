// How the stored total of experience moves: with an award, a correction, a level given or taken away.
import type { Effect, Path } from '../log/types.ts';
import { experienceAt, experienceFloor, levelOf, MAX_EXPERIENCE } from '../rules/experience.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { add, drop, own, put } from './effects.ts';

const totalPath = (c: Character): Path => ['characters', c.id, 'experience'];

/** The effect that brings the total to `next`. */
export const experienceTo = (c: Character, next: number): Effect[] => (next === c.experience ? [] : [add(totalPath(c), next - c.experience)]);

/** What one more level adds to the total: the points missing to it, noted so that they can go with it. */
export function levelLends(c: Character): Effect[] {
  const reached = levelOf(c) + 1;
  const missing = experienceAt(reached) - c.experience;
  const key = String(reached);
  return missing > 0 ? [add(totalPath(c), missing), put(['characters', c.id, 'experienceLent', key], missing, own(c.experienceLent, key))] : [];
}

/** What goes with the last level taken away: the points it added, never those of the level below. */
export function levelReturns(c: Character): Effect[] {
  const key = String(levelOf(c));
  const lent = own(c.experienceLent, key);
  if (lent === undefined) return [];
  return [...experienceTo(c, Math.max(c.experience - lent, experienceAt(levelOf(c) - 1))), drop(['characters', c.id, 'experienceLent', key], lent)];
}

const isTotal = (path: Path): boolean => path.length === 3 && path[0] === 'characters' && path[2] === 'experience';

/** The highest an undo may bring a total to; null for any other counter. */
export const experienceLimit = (_state: CampaignState, path: Path): number | null => (isTotal(path) ? MAX_EXPERIENCE : null);

/** The lowest: that of the level the character has now. */
export function experienceLowest(state: CampaignState, path: Path): number {
  const c = isTotal(path) ? own(state.characters, path[1] ?? '') : undefined;
  return c ? experienceFloor(c) : 0;
}
