// Campaign authority and signer checks. Offline and pure.
import { DOMAINS, labelled } from '../crypto/domains.ts';
import type { SigningKeyPair } from '../crypto/ed25519.ts';
import { sha256 } from '../crypto/hash.ts';
import { toBase64Url } from '../encoding/base64url.ts';
import { canonicalBytes } from '../encoding/json.ts';
import type { CampaignId, Key, LogPoint } from '../log/types.ts';
import { TrustError } from './errors.ts';
import { deriveAuthority, keyId, sameHolder } from './keys.ts';
import { signObject, verifySigned } from './signed.ts';
import type { Capability, FactPoint, Genesis, GenesisBody, Lease, Presented, Rotation, SignedGrant, SignedRevocation } from './types.ts';

/** The genesis and the rotations a party has accepted, in order. */
export interface Trust {
  readonly genesis: Genesis
  readonly rotations: readonly Rotation[]
}

export function makeGenesis(input: { readonly campaign: CampaignId, readonly root: SigningKeyPair, readonly created: string }): Genesis {
  const authority = deriveAuthority(input.root.secretKey, input.campaign, 0);
  const body: GenesisBody = {
    kind: 'campaign',
    campaign: input.campaign,
    authority: toBase64Url(authority.publicKey),
    dm: toBase64Url(input.root.publicKey),
    created: input.created,
  };
  return signObject(body, input.root);
}

/** What the first epoch of the campaign names as its `prev`. */
export function hashGenesis(genesis: Genesis): string {
  return toBase64Url(sha256(labelled(DOMAINS.genesisHash, canonicalBytes(genesis))));
}

export function openTrust(genesis: Genesis, campaign: CampaignId): Trust {
  if (genesis.body.kind !== 'campaign') throw new TrustError('format', 'not a genesis');
  if (genesis.body.campaign !== campaign) throw new TrustError('campaign', 'the genesis is of another campaign');
  if (genesis.by !== genesis.body.dm) throw new TrustError('signer', "the genesis is signed by the DM's person root");
  if (!verifySigned(genesis)) throw new TrustError('signature', 'the genesis signature does not verify');
  if (keyId(genesis.body.authority) === null) throw new TrustError('format', 'the authority is not a valid key');
  return { genesis, rotations: [] };
}

/** The authorities in order: index 0 is the genesis one, the last is current. */
function authorities(trust: Trust): Key[] {
  return [trust.genesis.body.authority, ...trust.rotations.map((r) => r.body.new)];
}

export function currentAuthority(trust: Trust): Key {
  return authorities(trust).at(-1) as Key;
}

/** Adds a rotation the party has not seen; the same rotation again changes nothing. */
export function addRotation(trust: Trust, rotation: Rotation): Trust {
  if (trust.rotations.some((known) => known.sig === rotation.sig)) return trust;
  const { body } = rotation;
  if (body.kind !== 'rotation') throw new TrustError('format', 'not a rotation');
  if (body.campaign !== trust.genesis.body.campaign) throw new TrustError('campaign', 'the rotation is of another campaign');
  if (rotation.by !== trust.genesis.body.dm) throw new TrustError('signer', "a rotation is signed by the DM's person root");
  if (!verifySigned(rotation)) throw new TrustError('signature', 'the rotation signature does not verify');
  const chain = authorities(trust);
  if (body.old !== chain.at(-1)) {
    const replaced = chain.slice(0, -1).includes(body.old);
    throw new TrustError(replaced ? 'replaced' : 'signer', replaced ? 'that authority was already replaced' : 'the old key is not an authority');
  }
  if (body.counter !== chain.length) throw new TrustError('counter', `the next rotation has counter ${chain.length}`);
  if (keyId(body.new) === null) throw new TrustError('format', 'the new authority is not a valid key');
  for (const grant of body.grants) {
    if (grant.body.kind !== 'grant' || grant.by !== body.new || !verifySigned(grant) || grant.body.campaign !== body.campaign) {
      throw new TrustError('grant', 'a grant in the rotation is not signed by the new authority');
    }
  }
  return { ...trust, rotations: [...trust.rotations, rotation] };
}

/** The era whose authority signed with `key`, or -1. */
function eraOf(trust: Trust, key: Key): number {
  return authorities(trust).indexOf(key);
}

const isCurrent = (trust: Trust, era: number): boolean => era === trust.rotations.length;

function revoked(grant: SignedGrant, revocations: readonly SignedRevocation[]): boolean {
  return revocations.some((r) => {
    // A revocation counts only within its own era: a thief holding an old authority cannot revoke new grants.
    if (r.body.kind !== 'revocation' || r.by !== grant.by || r.body.campaign !== grant.body.campaign || !verifySigned(r)) return false;
    const { target } = r.body;
    return 'grant' in target ? target.grant === grant.body.id : sameHolder(target.key, grant.body.holder);
  });
}

/** The grants of `era` that give `cap` to `key`, not revoked. */
function grantsIn(trust: Trust, era: number, key: Key, presented: Presented): SignedGrant[] {
  const authority = authorities(trust)[era];
  const carried = trust.rotations.flatMap((r) => r.body.grants);
  return [...presented.grants, ...carried].filter(
    (g) =>
      g.body.kind === 'grant' &&
      g.by === authority &&
      g.body.campaign === trust.genesis.body.campaign &&
      sameHolder(g.body.holder, key) &&
      verifySigned(g) &&
      !revoked(g, presented.revocations),
  );
}

function holdsIn(trust: Trust, era: number, key: Key, cap: Capability, presented: Presented): boolean {
  return grantsIn(trust, era, key, presented).some((g) => g.body.caps.includes(cap));
}

/** Whether `key` holds `cap` from the current authority. */
export function holds(trust: Trust, key: Key, cap: Capability, presented: Presented): boolean {
  return holdsIn(trust, trust.rotations.length, key, cap, presented);
}

/** Whether `key` may sign the `campaign` commands and decide pending ones. */
export function canActAsDm(trust: Trust, key: Key, presented: Presented): boolean {
  return holds(trust, key, 'act-as-dm', presented);
}

/** `revokeDevice` may target only a key that holds no grant: players' phones and browsers. */
export function revocableByDevice(trust: Trust, key: Key, presented: Presented): boolean {
  return grantsIn(trust, trust.rotations.length, key, { grants: presented.grants, revocations: [] }).length === 0;
}

export type LeaseFailure = 'signature' | 'campaign' | 'signer' | 'restore' | 'replaced';
export type LeaseCheck = { readonly ok: true, readonly era: number } | { readonly ok: false, readonly reason: LeaseFailure };

export interface HistoryOptions {
  /** Ancestry in the log: given, a lease of a replaced authority is accepted for what lies before its rotation. */
  readonly precedesOrEqual?: (a: LogPoint, b: LogPoint) => boolean
}

const samePoint = (a: FactPoint | null, b: FactPoint): boolean =>
  a !== null && a.epoch === b.epoch && a.seq === b.seq && a.hash === b.hash;

/** The era a lease belongs to, from its signer: an authority itself, or a holder of issue-lease or force-lease. */
function leaseEra(trust: Trust, lease: Lease, presented: Presented): { era: number, byAuthority: boolean } | null {
  const authorityEra = eraOf(trust, lease.by);
  if (authorityEra >= 0) return { era: authorityEra, byAuthority: true };
  const cap: Capability = lease.body.forced ? 'force-lease' : 'issue-lease';
  for (let era = trust.rotations.length; era >= 0; era--) {
    if (holdsIn(trust, era, lease.by, cap, presented)) return { era, byAuthority: false };
  }
  return null;
}

export function checkLease(trust: Trust, lease: Lease, presented: Presented, options: HistoryOptions = {}): LeaseCheck {
  if (lease.body.kind !== 'lease' || !verifySigned(lease)) return { ok: false, reason: 'signature' };
  if (lease.body.campaign !== trust.genesis.body.campaign) return { ok: false, reason: 'campaign' };
  const found = leaseEra(trust, lease, presented);
  if (!found) return { ok: false, reason: 'signer' };
  const { era, byAuthority } = found;
  if (byAuthority) {
    // An authority signs only the restore lease right after its own rotation; the genesis authority none.
    const rotation = trust.rotations[era - 1];
    if (!rotation) return { ok: false, reason: 'signer' };
    if (!lease.body.forced || !samePoint(lease.body.parent, rotation.body.after)) return { ok: false, reason: 'restore' };
  }
  if (!isCurrent(trust, era)) {
    // Only a check of history accepts a replaced authority, and only for epochs that start up to its rotation.
    const until = (trust.rotations[era] as Rotation).body.after;
    const { parent } = lease.body;
    const precedes = options.precedesOrEqual;
    if (!precedes || (parent !== null && !precedes(parent, until))) return { ok: false, reason: 'replaced' };
  }
  return { ok: true, era };
}

export type TableFailure = LeaseFailure | 'table' | 'run-table';

/**
 * The client's check of a table at join: lease, its table key, run-table. Only the
 * current authority counts here: a client that knows a rotation refuses every table of the authority it replaced.
 */
export function checkTable(
  trust: Trust,
  input: { readonly lease: Lease, readonly table: Key, readonly presented: Presented },
): { readonly ok: true } | { readonly ok: false, readonly reason: TableFailure } {
  const lease = checkLease(trust, input.lease, input.presented);
  if (!lease.ok) return lease;
  if (!sameHolder(input.lease.body.table, input.table)) return { ok: false, reason: 'table' };
  if (!holdsIn(trust, lease.era, input.table, 'run-table', input.presented)) return { ok: false, reason: 'run-table' };
  return { ok: true };
}
