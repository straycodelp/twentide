// What the service and the process of a campaign tell each other.
import type { CheckFile, CheckLimits } from './check-file.ts';
import type { ServiceKey } from './keys.ts';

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
  /** Makes the campaign, in a folder that has none. */
  readonly create: NewCampaign | null
}

/** A campaign with nothing in it, or that of the backup at the path `backup`, already checked. */
export type NewCampaign = { readonly name: string, readonly dmName: string } | { readonly name: string, readonly backup: string };

/** What a DM did that the record of access keeps. */
export type Recorded = 'restoreBackup' | 'addPack' | 'removePack';

export type ToWorker = OpenCampaign | CheckFile | { readonly t: 'ping' } | { readonly t: 'stop' };

export type FromWorker =
  /** The process takes connections. */
  | { readonly t: 'ready' }
  /** The link that asks to join; null while the campaign is not open and only its DM is taken. Told before `ready`. */
  | { readonly t: 'invitation', readonly invitation: string | null }
  /** The campaign's name, at every opening and when a restore changes it. */
  | { readonly t: 'name', readonly name: string }
  /** `by`: the connection it was asked on, as the service named it. */
  | { readonly t: 'done', readonly by: string, readonly action: Recorded }
  | { readonly t: 'failed', readonly detail: string }
  | { readonly t: 'pong' };
