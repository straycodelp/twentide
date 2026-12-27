// The amounts typed in the damage panel, and what each target takes of them.
import { damageTaken, type DamageTaken, type DamageType, type Defences } from '@twentide/core';

export const MAX_AMOUNT = 100_000;

export interface TypedPart {
  readonly amount: string
  /** Null: of no type said. */
  readonly type: DamageType | null
}

export const NO_PARTS: readonly TypedPart[] = [{ amount: '', type: null }];

/** A whole amount of at most `MAX_AMOUNT`; null for what is empty or not one. */
export function amountOf(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= MAX_AMOUNT ? n : null;
}

/** Types in place of those there were; the first amount typed stays. */
export const partsFor = (types: readonly DamageType[], parts: readonly TypedPart[]): readonly TypedPart[] => {
  const amount = parts[0]?.amount ?? '';
  return types.length === 0 ? [{ amount, type: null }] : types.map((type, i) => ({ amount: i === 0 ? amount : '', type }));
};

export interface Taken extends DamageTaken {
  /** What stands for a target with no amount of its own; null when nothing right is typed. */
  readonly common: number | null
}

/** A part left empty counts for nothing beside one that is typed. */
export function takenOf(parts: readonly TypedPart[], defences: Defences, half: boolean): Taken {
  const amounts = parts.map((p) => amountOf(p.amount));
  const right = amounts.some((n) => n !== null) && parts.every((p, i) => amounts[i] !== null || p.amount.trim() === '');
  const taken = damageTaken(parts.map((p, i) => ({ type: p.type, amount: amounts[i] ?? 0 })), defences, half);
  return { ...taken, common: right ? Math.min(taken.total, MAX_AMOUNT) : null };
}
