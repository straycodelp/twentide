// Experience points and the level they make due. What is stored is the total; the level due is always worked out.
import type { Character } from '../state/types.ts';

/** The total that reaches each level, from level 1: the Character Advancement table of the SRD 5.2.1. */
export const EXPERIENCE_BY_LEVEL: readonly number[] = [
  0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000,
  85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000, 305_000, 355_000,
];
/** The highest total a character may have. */
export const MAX_EXPERIENCE = 1_000_000;

type Advancing = Pick<Character, 'classes' | 'experience'>;

/** The levels of every class together. */
export const levelOf = (c: Advancing): number => c.classes.reduce((sum, k) => sum + k.levels, 0);

/** The least a character of a level has. */
export const experienceAt = (level: number): number => EXPERIENCE_BY_LEVEL[level - 1] ?? 0;

/** The least this character has. */
export const experienceFloor = (c: Advancing): number => experienceAt(levelOf(c));

/**
 * The character's total. A level adds what is missing to the total it finds, so what is stored is below that of the level
 * only after undoing, out of order, a level taken away and a correction.
 */
export const experienceOf = (c: Advancing): number => Math.max(c.experience, experienceFloor(c));

/** How many levels the character's experience makes due; it means nothing in a campaign where the DM gives the levels. */
export function levelsDue(c: Advancing): number {
  const total = experienceOf(c);
  return Math.max(0, EXPERIENCE_BY_LEVEL.filter((from) => from <= total).length - levelOf(c));
}

/** The total that reaches the next level; null at the last. */
export const nextLevelAt = (c: Advancing): number | null => EXPERIENCE_BY_LEVEL[levelOf(c)] ?? null;
