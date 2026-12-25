// The monsters that left the order of a fight, read back from the facts: the fight itself forgets them.
import type { Fact } from '../log/types.ts';
import { isUndoOf } from '../pipeline/decide.ts';
import type { Combat, Combatant, CombatantId } from '../state/types.ts';

export interface RemovedMonster {
  readonly id: CombatantId
  readonly name: string
  /** Its entry in the packs, or null for one written by hand. */
  readonly monster: string | null
  /** At 0 hit points when it left; null when its maximum was not known. */
  readonly down: boolean | null
}

/** Those taken out of the fight `combat` and not back in it, in the order they left. One whose arrival was undone never was in it. */
export async function removedMonsters(facts: AsyncIterable<Fact> | Iterable<Fact>, combat: string): Promise<RemovedMonster[]> {
  const removed = new Map<CombatantId, RemovedMonster>();
  let current: string | null = null;
  for await (const fact of facts) {
    if (fact.status !== 'accepted') continue;
    const undoes = fact.resolves !== undefined && isUndoOf(fact, fact.resolves);
    for (const e of fact.effects) {
      if (e.path[0] !== 'combat') continue;
      if (e.path.length === 1 && e.op === 'set') current = (e.value as unknown as Combat | null)?.id ?? null;
      const id = e.path[1] === 'combatants' && e.path.length === 3 ? e.path[2] : undefined;
      if (id === undefined || current !== combat) continue;
      if (e.op === 'put') removed.delete(id);
      if (e.op !== 'drop' || undoes) continue;
      const gone = e.prev as unknown as Combatant;
      if (gone.kind === 'monster') removed.set(id, { id, name: gone.name, monster: gone.monster, down: gone.maxHp === null ? null : gone.damage >= gone.maxHp });
    }
  }
  return [...removed.values()];
}
