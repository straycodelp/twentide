// What the service and the process of a campaign tell each other.
import type { CheckFile, CheckLimits } from './check-file.ts';
import type { ServiceKey } from './keys.ts';
import type { Terms } from '../terms.ts';

/** The first message of the service: the campaign to open. */
export interface OpenCampaign {
  readonly t: 'open'
  /** The folder of the campaign, which exists. */
  readonly dir: string
  /** Those of this campaign alone. */
  readonly keys: readonly ServiceKey[]
  /** The files of the packs the program brings. */
  readonly packs: readonly string[]
  readonly code: string
  /** The page of the campaign, which its invitation opens. */
  readonly page: string
  /** The local socket to take connections on. */
  readonly socket: string
  readonly check: CheckLimits
  readonly terms: Terms
  /** Makes the campaign, in a folder that has none. */
  readonly create: NewCampaign | null
}

/** A campaign with nothing in it, or that of the backup at the path `backup`, already checked. */
export type NewCampaign = { readonly name: string, readonly dmName: string } | { readonly name: string, readonly backup: string };

/** What was done over a connection that the record of access keeps. */
export type Recorded = 'newInvitation' | 'restoreBackup' | 'addPack' | 'removePack' | 'admitDevice';

/** From now on the campaign may do this. */
export interface NewTerms {
  readonly t: 'terms'
  readonly terms: Terms
}

export type ToWorker = OpenCampaign | CheckFile | NewTerms | { readonly t: 'ping' } | { readonly t: 'stop' };

export type FromWorker =
  /** The process takes connections. */
  | { readonly t: 'ready' }
  /** The link that asks to join; null while the campaign is not open and only its DM is taken. Told before `ready`. */
  | { readonly t: 'invitation', readonly invitation: string | null }
  /** The campaign's name, at every opening and when a restore changes it. */
  | { readonly t: 'name', readonly name: string }
  /** Who the players are, at every opening and when one comes or goes. */
  | { readonly t: 'players', readonly players: readonly string[] }
  /** The device on the connection `by` may enter. */
  | { readonly t: 'admitted', readonly by: string }
  /** An admitted device of this player is on the connection `by`. */
  | { readonly t: 'player', readonly by: string, readonly person: string, readonly name: string }
  /** `by`: the connection it was asked on, as the service named it. */
  | { readonly t: 'done', readonly by: string, readonly action: Recorded }
  /** What the campaign did, or did not do, by itself. */
  | { readonly t: 'noted', readonly action: 'refused' | 'dropReplaced', readonly detail: string }
  | { readonly t: 'failed', readonly detail: string }
  | { readonly t: 'pong' };
