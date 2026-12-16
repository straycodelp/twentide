// The content of `epochStart`.
import type { Json } from '../encoding/json.ts';
import { signObject, verifySigned } from '../trust/signed.ts';
import type { FactPoint, Lease, LeaseBody } from '../trust/types.ts';
import type { SigningKeyPair } from '../crypto/ed25519.ts';
import { toBase64Url } from '../encoding/base64url.ts';
import { sameHolder } from '../trust/keys.ts';
import type { CampaignId, EpochId, Fact, Key, SystemEvent } from './types.ts';

/** Protocol versions this code speaks. */
export const PROTOCOL_RANGE: readonly [number, number] = [1, 1];

export interface EpochStart {
  readonly lease: Lease
  readonly parent: FactPoint | null
  readonly table: Key
  readonly engine: string
  readonly packs: Readonly<Record<string, string>>
  readonly protocol: readonly [number, number]
}

/** A lease the table signs for its own epoch, as holder of issue-lease. */
export function ownLease(campaign: CampaignId, epoch: EpochId, parent: FactPoint | null, key: SigningKeyPair): Lease {
  return signObject<LeaseBody>({ kind: 'lease', campaign, epoch, parent, table: toBase64Url(key.publicKey), forced: false }, key);
}

const samePoint = (a: FactPoint | null, b: FactPoint | null): boolean =>
  a === b || (a !== null && b !== null && a.epoch === b.epoch && a.seq === b.seq && a.hash === b.hash);

/** Why `lease` cannot start the next epoch of this table, or null when it can. Its signer is checked by clients. */
export function leaseMismatch(lease: Lease, campaign: CampaignId, parent: FactPoint | null, table: Key): string | null {
  if (!verifySigned(lease)) return 'signature';
  if (lease.body.campaign !== campaign) return 'campaign';
  if (!sameHolder(lease.body.table, table)) return 'table';
  if (!samePoint(lease.body.parent, parent)) return 'parent';
  return null;
}

export function epochStartEvent(start: EpochStart): SystemEvent {
  return { type: 'epochStart', ...(start as unknown as Record<string, Json>) };
}

/** The `epochStart` of a fact, or null when it is not one. */
export function epochStartOf(fact: Fact): EpochStart | null {
  if (fact.system?.type !== 'epochStart') return null;
  const { type: _type, ...rest } = fact.system;
  return rest as unknown as EpochStart;
}
