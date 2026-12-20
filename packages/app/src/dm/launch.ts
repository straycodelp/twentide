// What an encounter puts into the fight.
import type { CharacterId, Encounter } from '@twentide/core';
import { combatantId, combatId } from '../ids.ts';

/** One name per monster; those that share a name are numbered across the whole encounter. */
export function monsterNames(monsters: Encounter['monsters']): string[] {
  const names = monsters.flatMap((m) => Array.from({ length: m.count }, () => m.name));
  return names.map((name, i) => (names.filter((n) => n === name).length === 1 ? name : `${name} ${names.slice(0, i + 1).filter((n) => n === name).length}`));
}

/** The arguments of `startCombat` for `encounter` with these characters. */
export function launchArgs(encounter: Encounter, characters: readonly CharacterId[]): Record<string, unknown> {
  const names = monsterNames(encounter.monsters);
  const copies = encounter.monsters.flatMap((m) => Array.from({ length: m.count }, () => m));
  return {
    combat: combatId(),
    encounter: encounter.id,
    combatants: [
      ...characters.map((character) => ({ kind: 'character', id: combatantId(), character })),
      ...copies.map((m, i) => ({ kind: 'monster', id: combatantId(), name: names[i], monster: m.monster, ac: m.ac, maxHp: m.maxHp, reveal: m.reveal })),
    ],
  };
}
