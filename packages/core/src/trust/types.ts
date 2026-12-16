// Trust objects.
import type { CampaignId, EpochId, Key, LogPoint } from '../log/types.ts';

export interface Signed<B> {
  readonly body: B
  readonly by: Key
  /** Over `twentide/<body.kind>/sig/1` || 0 || canonical JSON of body. */
  readonly sig: string
}

export type FactPoint = LogPoint & { readonly hash: string };

export interface GenesisBody {
  readonly kind: 'campaign'
  readonly campaign: CampaignId
  /** The authority of counter 0. */
  readonly authority: Key
  /** The DM's person root, which signs the genesis and every rotation. */
  readonly dm: Key
  readonly created: string
}

export interface RotationBody {
  readonly kind: 'rotation'
  readonly campaign: CampaignId
  readonly old: Key
  readonly new: Key
  readonly counter: number
  /** The backup's last fact: what the old authority signed up to here stays valid. */
  readonly after: FactPoint
  /** Grants of the new authority to the restored program's own keys. */
  readonly grants: readonly SignedGrant[]
}

export type Capability = 'run-table' | 'issue-lease' | 'force-lease' | 'act-as-dm' | 'replica';

export interface GrantBody {
  readonly kind: 'grant'
  readonly id: string
  readonly campaign: CampaignId
  readonly holder: Key
  readonly caps: readonly Capability[]
  readonly issued: string
}

export interface LeaseBody {
  readonly kind: 'lease'
  readonly campaign: CampaignId
  readonly epoch: EpochId
  readonly parent: FactPoint | null
  readonly table: Key
  readonly supersedes?: EpochId
  readonly forced: boolean
}

export interface RevocationBody {
  readonly kind: 'revocation'
  readonly campaign: CampaignId
  readonly target: { readonly grant: string } | { readonly key: Key }
  /** Always empty: what the target signed before the revocation was recorded stays valid. */
  readonly cut: readonly LogPoint[]
  readonly issued: string
}

export type Genesis = Signed<GenesisBody>;
export type Rotation = Signed<RotationBody>;
export type SignedGrant = Signed<GrantBody>;
export type Lease = Signed<LeaseBody>;
export type SignedRevocation = Signed<RevocationBody>;

/** What a party presents at a join: grants and revocations it holds. */
export interface Presented {
  readonly grants: readonly SignedGrant[]
  readonly revocations: readonly SignedRevocation[]
}
