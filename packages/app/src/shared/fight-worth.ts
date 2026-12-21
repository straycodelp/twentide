// The monsters whose experience the end of a fight shares out, and the share of each character.
import type { RemovedMonster } from '@twentide/core';
import type { Fighter } from './Combat.tsx';

export interface Worth {
  readonly id: string
  readonly name: string
  readonly xp: number
  readonly removed: boolean
  /** Ticked before the DM says anything. */
  readonly defeated: boolean
}

/**
 * The monsters worth points, those taken out of the order last. Defeated are those down; one taken out counts as
 * defeated also when its hit points are not known, since a monster usually leaves the order because it fell.
 */
export function worthOf(fighters: readonly Fighter[], removed: readonly RemovedMonster[], xpOf: (monster: string) => number | null): Worth[] {
  const present = new Set(fighters.map((f) => f.id));
  const all = [
    ...fighters.flatMap((f) => (f.character === null ? [{ id: f.id, name: f.name, xp: f.xp ?? 0, removed: false, defeated: f.down === true }] : [])),
    ...removed.flatMap((m) => (present.has(m.id) ? [] : [{ id: m.id, name: m.name, xp: (m.monster === null ? null : xpOf(m.monster)) ?? 0, removed: true, defeated: m.down !== false }])),
  ];
  return all.filter((m) => m.xp > 0);
}

/** The points of the monsters `ticked`, and each character's part of them, rounded down. */
export function shareOf(worth: readonly Worth[], ticked: ReadonlySet<string>, characters: number): { readonly sum: number, readonly each: number } {
  const sum = worth.reduce((total, m) => total + (ticked.has(m.id) ? m.xp : 0), 0);
  return { sum, each: characters === 0 ? 0 : Math.floor(sum / characters) };
}
