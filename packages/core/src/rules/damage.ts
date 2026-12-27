// Damage by type against what a creature resists, is immune to or is vulnerable to.
import { damageDealt, type DefenseKind } from 'srd-rules-engine/engine/defenses';
import type { DamageType } from '../state/types.ts';

export type Defences = Readonly<Record<DefenseKind, readonly string[]>>;

/** Null: of no type said, so nothing changes it. */
export interface DamagePart {
  readonly amount: number
  readonly type: DamageType | null
}

export interface PartTaken extends DamagePart {
  readonly dealt: number
  /** The defences that hold against its type, whatever the amount. */
  readonly applied: readonly DefenseKind[]
}

export interface DamageTaken {
  readonly total: number
  readonly parts: readonly PartTaken[]
}

/** Half of the whole, rounded down once: what the rounding of each part loses goes back to the first odd ones. */
function halved(parts: readonly DamagePart[]): DamagePart[] {
  let spare = Math.floor(parts.filter((p) => p.amount % 2 === 1).length / 2);
  return parts.map((p) => {
    const up = p.amount % 2 === 1 && spare > 0;
    if (up) spare -= 1;
    return { ...p, amount: Math.floor(p.amount / 2) + (up ? 1 : 0) };
  });
}

/** `half`: a save that halves, counted before the defences. `amount` of each part is what reaches them. */
export function damageTaken(parts: readonly DamagePart[], defences: Defences, half: boolean): DamageTaken {
  const lines = (['resistance', 'immunity', 'vulnerability'] as const).flatMap((kind) => defences[kind].map((damage) => ({ kind, damage })));
  const taken = (half ? halved(parts) : parts).map((p) => ({ ...p, ...damageDealt(p.amount, p.type ?? undefined, lines) }));
  return { total: taken.reduce((sum, p) => sum + p.dealt, 0), parts: taken };
}
