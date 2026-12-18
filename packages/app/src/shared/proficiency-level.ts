// A skill's proficiency level as words, and the level a forced `skillLevel` value stands for.
import { PROFICIENCY_LEVELS, type ProficiencyLevel } from '@twentide/core';
import type { MessageKey, Translate } from '../i18n/index.ts';

const NAMES: Readonly<Record<ProficiencyLevel, MessageKey>> = {
  none: 'common.none',
  half: 'explain.halfProficiency',
  proficient: 'explain.proficiency',
  expertise: 'explain.expertise',
};

export const levelName = (t: Translate, level: ProficiencyLevel): string => t(NAMES[level]);

/** The words for a forced `skillLevel` value; the number itself when it names no level. */
export function levelValueName(t: Translate, value: number): string {
  const level = PROFICIENCY_LEVELS[value];
  return level === undefined ? String(value) : levelName(t, level);
}

export const isLevelKey = (key: string): boolean => key.startsWith('skillLevel.');
