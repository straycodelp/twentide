// The history of a fight by its rounds and turns, and of one character.
import type { HistoryEntry, HistoryTurn } from '@twentide/core';

export interface TurnGroup {
  readonly of: HistoryTurn['of']
  /** The latest first. */
  readonly entries: readonly HistoryEntry[]
}

export interface RoundGroup {
  /** Null outside a fight; 0 while the order is made. */
  readonly round: number | null
  readonly turns: readonly TurnGroup[]
}

/** Told by the title of the turn that follows. */
const PASSING: ReadonlySet<string> = new Set(['nextTurn', 'endMyTurn']);

const sameWhose = (a: HistoryTurn['of'], b: HistoryTurn['of']): boolean => a?.character === b?.character && a?.name === b?.name;

/** `entries` oldest first; the groups the latest first, and none for a turn in which nothing was done. */
export function byTurn(entries: readonly HistoryEntry[]): RoundGroup[] {
  const rounds: { fight: string | null, round: number | null, turns: { of: HistoryTurn['of'], entries: HistoryEntry[] }[] }[] = [];
  for (const e of entries.toReversed()) {
    if (PASSING.has(e.type) && e.status === 'accepted') continue;
    const [fight, round] = [e.turn?.fight ?? null, e.turn?.round ?? null];
    let group = rounds.at(-1);
    if (group === undefined || group.fight !== fight || group.round !== round) rounds.push((group = { fight, round, turns: [] }));
    const turn = group.turns.at(-1);
    if (turn !== undefined && sameWhose(turn.of, e.turn?.of)) turn.entries.push(e);
    else group.turns.push({ of: e.turn?.of, entries: [e] });
  }
  return rounds.map(({ round, turns }) => ({ round, turns }));
}

/** Whether an entry is about `character`, or happened in its turn. */
export function concerns({ summary, targets, saves, turn }: HistoryEntry, character: string): boolean {
  return (
    turn?.of?.character === character ||
    Object.values(summary).includes(character) ||
    targets?.some(({ target }) => 'character' in target && target.character === character) === true ||
    saves?.some((s) => s.character === character) === true
  );
}
