// The concentration saves a character still owes, read from the history.
import { createContext, useContext } from 'react';
import type { HistoryEntry } from '@twentide/core';

export interface DueSave {
  /** The entry of the damage, as `epoch:seq`. */
  readonly entry: string
  readonly dc: number
}

/** Another concentration: what was owed for the one before is void. */
const startsOrEnds = (e: HistoryEntry): boolean =>
  e.type === 'startConcentration' || e.type === 'endConcentration' || (e.type === 'castSpell' && typeof e.summary['concentration'] === 'string');

/** The saves `character` owes, the oldest first; `entries` in their order. Each save made answers the oldest. */
export function dueSaves(entries: readonly HistoryEntry[], character: string): DueSave[] {
  return entries.reduce<DueSave[]>((due, e) => {
    if (e.status !== 'accepted') return due;
    if (e.summary['character'] === character) {
      if (startsOrEnds(e)) return [];
      if (e.type === 'concentrationSave') return due.slice(1);
    }
    const asked = (e.saves ?? []).filter((s) => s.character === character);
    return [...due, ...asked.map(({ dc }) => ({ entry: `${e.at.epoch}:${e.at.seq}`, dc }))];
  }, []);
}

/** The DC of the next save a character owes, null when none is known. */
export type AskDue = (character: string) => Promise<number | null>;

export const DueSavesContext = createContext<AskDue>(() => Promise.resolve(null));

export const useAskDue = (): AskDue => useContext(DueSavesContext);
