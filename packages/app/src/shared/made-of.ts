// What a number is made of, to be said in a line beside it.
import type { Explained } from '@twentide/core';

export interface MadePart {
  readonly part: Explained['parts'][number]['part']
  readonly value: number
  /** The entry or the ability that names the part; null when the part's own word does. */
  readonly ref: string | null
}

const MINUS = '−';
/** Between a value and its name, so that a line breaks between the parts. */
const JOINED = '\u00a0';

/**
 * The parts that count, in the order of the derivation. Null when there is nothing to say: no breakdown, or a number
 * fixed by hand, which its parts do not make.
 */
export function madeOf(explained: Explained | null): readonly MadePart[] | null {
  if (!explained?.parts || explained.forced) return null;
  return explained.parts
    .filter((p) => p.part === 'armor' || p.value !== 0)
    .map(({ part, value, ref }) => ({ part, value, ref: part === 'shield' ? null : ref }));
}

/** Whether there is more than an ability, which the row of a skill names already. */
export const beyondAbility = (parts: readonly MadePart[]): boolean => parts.some((p) => p.part !== 'ability');

/** "= 10 + 2 Dexterity"; a part alone is named without its value, which is the number itself. */
export function sumText(parts: readonly MadePart[], nameOf: (part: MadePart) => string): string {
  const [first] = parts;
  if (parts.length === 1 && first) return `= ${nameOf(first)}`;
  const terms = parts.map((p, i) => {
    const sign = i === 0 ? (p.value < 0 ? MINUS : '') : p.value < 0 ? ` ${MINUS} ` : ' + ';
    return `${sign}${Math.abs(p.value)}${p.part === 'base' ? '' : `${JOINED}${nameOf(p)}`}`;
  });
  return `= ${terms.join('')}`;
}
