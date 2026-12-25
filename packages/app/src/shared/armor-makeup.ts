// What an armor class is made of, to be named in a line under the number.
import type { Explained } from '@twentide/core';

export interface MakeupPart {
  readonly part: NonNullable<Explained['parts']>[number]['part']
  /** The entry or the ability that names the part; null when the part's own word does. */
  readonly ref: string | null
}

/**
 * The parts worth naming, base left out: empty for an armor class that is the base alone. Null when there is nothing
 * to say: no breakdown, or a number fixed by hand, which its parts do not make.
 */
export function armorMakeup(explained: Explained | null): readonly MakeupPart[] | null {
  if (!explained?.parts || explained.forced) return null;
  return explained.parts
    .filter((p) => p.part !== 'base' && (p.part === 'armor' || p.value !== 0))
    .map(({ part, ref }) => ({ part, ref: part === 'shield' ? null : ref }));
}
