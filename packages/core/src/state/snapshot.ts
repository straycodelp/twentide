// Snapshots are a cache of the log.
import { DOMAINS } from '../crypto/domains.ts';
import { hashJson } from '../crypto/hash.ts';
import { toBase64Url } from '../encoding/base64url.ts';
import type { Fact, LogPoint } from '../log/types.ts';
import { STATE_SCHEMA_VERSION } from './migrations.ts';
import type { CampaignState } from './types.ts';

export const SNAPSHOT_EVERY = 500;
/** How long as JSON the facts after a snapshot may be: opening reads them all. */
export const SNAPSHOT_LENGTH = 4 * 1024 * 1024;

export interface Snapshot {
  readonly at: LogPoint
  readonly state: CampaignState
  readonly hash: string
  /** Version of the code that made it, to trace a wrong one. */
  readonly code: string
  /** The format of `state`: an older one is converted. */
  readonly sv: number
}

export function stateHash(state: CampaignState): string {
  return toBase64Url(hashJson(DOMAINS.stateHash, state));
}

/** Whether a snapshot is taken after `fact`, `since` facts after the last one, which are `length` long as JSON. */
export function snapshotDue(fact: Fact, since: number, length: number): boolean {
  const boundary = fact.system?.type === 'epochStart' || fact.system?.type === 'epochEnd';
  return boundary || since >= SNAPSHOT_EVERY || length >= SNAPSHOT_LENGTH;
}

export function takeSnapshot(at: LogPoint, state: CampaignState, code: string): Snapshot {
  return { at, state, hash: stateHash(state), code, sv: STATE_SCHEMA_VERSION };
}
