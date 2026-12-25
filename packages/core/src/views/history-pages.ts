// The history in parts: the last entries a player's view carries, and the older ones it asks for.
import { commandKey } from '../log/command.ts';
import type { Command, CommandKey, Fact, LogPoint } from '../log/types.ts';
import type { Log } from '../ports/types.ts';
import type { CampaignState } from '../state/types.ts';
import { history, HistoryReader, type ViewHistoryOptions } from './history.ts';
import type { HistoryEntry, RecentHistory, Viewer } from './types.ts';

/** Entries in a view, and in one answer to a request for older ones. */
export const HISTORY_PAGE = 50;

export interface HistoryPage {
  /** Oldest first. */
  readonly entries: readonly HistoryEntry[]
  readonly more: boolean
}

const keyOf = ({ epoch, seq }: LogPoint): string => `${epoch}:${seq}`;

/** The last entries of `facts` that `viewer` may see now. */
export function recentHistory(state: CampaignState, facts: readonly Fact[], viewer: Viewer, options: ViewHistoryOptions): RecentHistory {
  return Object.fromEntries(history(state, facts, viewer, options).slice(-HISTORY_PAGE).map((e) => [keyOf(e.at), e]));
}

/** The entries of one session, oldest first. */
export const inOrder = (entries: RecentHistory): HistoryEntry[] => Object.values(entries).toSorted((a, b) => a.at.seq - b.at.seq);

/** Which entries: just before `before` (the last ones when null), and none after `at`, the point of the state they are read with. */
export interface PageAsked {
  readonly before: LogPoint | null
  readonly at: LogPoint | null
  readonly limit?: number
}

const isAt = (fact: Fact, point: LogPoint | null): boolean => point !== null && fact.epoch === point.epoch && fact.seq === point.seq;

/** The entries of `log` that `viewer` may see now. An unknown point has none before it. */
export async function historyPage(state: CampaignState, log: Log, { before, at, limit = HISTORY_PAGE }: PageAsked, viewer: Viewer, options: ViewHistoryOptions): Promise<HistoryPage> {
  const reader = new HistoryReader(state, viewer, options, limit);
  let listed = true;
  let found = before === null;
  // To the end of the log: what was decided or undone later shows on the older entries.
  for await (const fact of log.facts(null)) {
    if (isAt(fact, before)) {
      found = true;
      listed = false;
    }
    reader.read(fact, listed);
    if (isAt(fact, at)) listed = false;
  }
  if (!found) return { entries: [], more: false };
  const commands = new Map<CommandKey, Command>();
  for (const key of reader.about) {
    const command = (await log.commandFacts(key)).find((f) => f.command && commandKey(f.command) === key)?.command;
    if (command) commands.set(key, command);
  }
  return { entries: reader.entries((key) => commands.get(key)), more: reader.more };
}
