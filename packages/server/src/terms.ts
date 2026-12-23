// What whoever runs the table lets a campaign do. A program on a PC sets no terms; a server may, and changes them while
// the table is open.
import type { CampaignState, Command, DropCode, Outcome } from '@twentide/core';
import type { ReadOnly } from './bridge.ts';

export interface Terms {
  /** Players the campaign may have; those it has already stay. Null: as many as it wants. */
  readonly players: number | null
  /** Why nothing is written any more; null while it is. */
  readonly readOnly: ReadOnly | null
}

export const NO_TERMS: Terms = { players: null, readOnly: null };

/** What says who may read, which goes on: a new phone, a lost one. */
const WHO_READS: readonly string[] = ['admitDevice', 'revokeDevice'];
/** Without room, taking a pack out is how to make some. */
const STILL: Readonly<Record<ReadOnly, ReadonlySet<string>>> = { lapsed: new Set(WHO_READS), space: new Set([...WHO_READS, 'setPacks']) };

const playersIn = ({ members }: CampaignState): number => Object.values(members).filter((m) => m.role === 'player').length;

/** Why `command`, which would be recorded with this outcome, is not taken; null when it is. */
export function refusedBy({ players, readOnly }: Terms, state: CampaignState, { type }: Command, outcome: Outcome): DropCode | null {
  // What was recorded before is answered from the log.
  if (outcome.kind !== 'record') return null;
  if (readOnly !== null && !STILL[readOnly].has(type)) return 'readOnly';
  if (players !== null && type === 'addMember' && outcome.resolution.status === 'accepted' && playersIn(state) >= players) return 'playersLimit';
  return null;
}
