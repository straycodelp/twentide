// The history in parts: the last entries a player's view carries, and the older ones it asks for.
import type { Fact, LogPoint } from '../log/types.ts';
import type { CampaignState } from '../state/types.ts';
import { history, type ViewHistoryOptions } from './history.ts';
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

/** The entries of `log` that `viewer` may see now, just before `before` (the last ones when null). An unknown point has none. */
export function historyPage(state: CampaignState, log: readonly Fact[], before: LogPoint | null, viewer: Viewer, options: ViewHistoryOptions): HistoryPage {
  const end = before === null ? log.length : log.findIndex((f) => f.epoch === before.epoch && f.seq === before.seq);
  if (end < 0) return { entries: [], more: false };
  const older = new Set(log.slice(0, end).map(keyOf));
  // Over the whole log: what was decided or undone later shows on the older entries.
  const entries = history(state, log, viewer, options).filter((e) => older.has(keyOf(e.at)));
  return { entries: entries.slice(-HISTORY_PAGE), more: entries.length > HISTORY_PAGE };
}
