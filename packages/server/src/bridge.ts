// What the DM's screens may ask of the program that holds the campaign, and what they are told.
import type { CommandKey, HistoryEntry, Reason, RemovedMonster, Skipped, View } from '@twentide/core';
import type { JoinAlerts, WaitingRequest } from '@twentide/table';

/** Where the source of this program is, offered to whoever uses it: a modified version gives the address of its own. */
export const SOURCE_URL = 'https://github.com/straycodelp/twentide';

/**
 * The largest files taken from outside, in bytes. A pack goes whole to every phone; a backup holds the packs too, and is
 * under the 100 MB that Cloudflare lets through in one request.
 */
export const PACK_FILE_MAX = 32 * 1024 * 1024;
export const BACKUP_FILE_MAX = 95 * 1024 * 1024;

/** Why a campaign on a server can only be read: its DM's plan ended, or it takes up far more than the plan gives. */
export type ReadOnly = 'lapsed' | 'space';

export interface OutboxItem {
  readonly command: CommandKey
  readonly type: string
  readonly status: 'sent' | 'accepted' | 'rejected' | 'pending' | 'dropped'
  readonly reasons?: readonly Reason[]
  readonly dropped?: string
}

export interface BackupStatus {
  /** Where automatic backups go; null until the DM picks a folder. */
  readonly folder: string | null
  /** The folder is on the disk the program's database is on. */
  readonly onSameDisk: boolean
  /** When the last automatic backup of this run was written, as ISO 8601. */
  readonly last: string | null
  /** The folder cannot be reached or written. */
  readonly failed: boolean
}

/** A backup sent to make a campaign from, always a new table. */
export type PickedCampaign = Omit<PickedBackup, 'newKeys'>;

/** A backup the DM picked, to confirm before it replaces the campaign. */
export interface PickedBackup {
  /** What confirms it. */
  readonly id: string
  readonly name: string
  readonly lastChange: string | null
  /** Its keys do not open here: the campaign gets new ones, and every phone scans the QR again. */
  readonly newKeys: boolean
}

/** A text in the languages it has, by their codes. */
export type InLanguages = Readonly<Record<string, string | undefined>>;

/** Who wrote a pack, where it is published and what it holds, as the pack says it. */
export interface PackAbout {
  readonly authors: readonly string[]
  readonly url: string | null
  readonly description: InLanguages
}

/** A pack the open table has loaded. */
export interface LoadedPack extends PackAbout {
  readonly id: string
  readonly hash: string
  readonly title: InLanguages
  readonly version: string
  /** Added by the DM from a file, not brought by the program. */
  readonly added: boolean
}

/** A pack file the DM picked: what to confirm before adding it, or why it cannot be added. */
export type PickedPack =
  | (PackAbout & {
      readonly problem: null
      /** What confirms it. */
      readonly id: string
      readonly title: InLanguages
      readonly version: string
      readonly entries: number
      readonly visibility: 'players' | 'dm'
      /** The version of the pack it replaces, or null for a new one. */
      readonly replaces: string | null
      /** The entries with an effect the program does not count yet, by name. */
      readonly idle: readonly InLanguages[]
    })
  | { readonly problem: 'file' | 'tooBig' | 'notPack' | 'builtIn' | 'same' | 'requires' | 'required' | 'dropsIds' | 'mistakes' | 'unsupported' | 'tooHeavy', readonly detail: string }

/** A device of a player that may enter. */
export interface MemberDevice {
  /** What revokes it. */
  readonly key: string
  readonly person: string
  readonly admitted: HistoryEntry['time']
  /** It came in by the player's account, without asking the DM. */
  readonly byAccount: boolean
  readonly connected: boolean
}

export interface DeskSnapshot {
  /** `damaged`: the campaign database cannot be read, and only a restore helps. `failed`: it can, but did not open.
   *  `moved`: the DM took it to a server, and it opens here only when they say so. */
  readonly phase: 'new' | 'open' | 'damaged' | 'newer' | 'failed' | 'moved'
  /** Why it did not open, and the folder of its data, which a server does not tell; only when `failed`. */
  readonly failure: { readonly detail: string, readonly folder: string | null } | null
  /** The campaign taken to a server, and when, as ISO 8601; only when `moved`. */
  readonly moved: { readonly name: string, readonly at: string } | null
  readonly campaign: { readonly id: string, readonly name: string } | null
  /** Which restore the campaign comes from, another for each; null when there was none. */
  readonly restored: string | null
  /** Join URLs to show as QR: the one the table listens on first, then the other addresses it could use. */
  readonly joinUrls: readonly string[]
  readonly view: View | null
  readonly outbox: readonly OutboxItem[]
  readonly waiting: readonly WaitingRequest[]
  readonly alerts: JoinAlerts
  /** The table listens on a network Windows calls public and the DM has not marked as trusted. */
  readonly publicNetwork: boolean
  readonly backup: BackupStatus
  readonly packs: readonly LoadedPack[]
  /** Ids of added packs that could not be loaded. */
  readonly unreadablePacks: readonly string[]
  /** What of the loaded packs does not count. */
  readonly skippedContent: readonly Skipped[]
  /** Null when the campaign can be played, as always on a PC. */
  readonly readOnly: ReadOnly | null
}

/** What a browser asks over its connection to a server. */
export interface DeskCall {
  /** 16 random bytes in base64url. Asked again under the same id, what was done is not done twice; a command takes it as its own. */
  readonly id: string
  /** A call of DeskBridge, or `newInvitation`. */
  readonly call: string
  /** Of `submit`: the type, the arguments, and what the screens showed: the campaign, the point of its log and `restored`. */
  readonly args: readonly unknown[]
}

export type DeskMessage =
  | { readonly t: 'answer', readonly id: string, readonly value: unknown }
  | { readonly t: 'failed', readonly id: string, readonly error: string }
  | { readonly t: 'snapshot', readonly snapshot: DeskSnapshot }
  /** Nothing happened, and the connection still holds. */
  | { readonly t: 'alive' };

/** Exposed to the screens as `window.twentide`. */
export interface DeskBridge {
  snapshot(): Promise<DeskSnapshot>
  create(input: { readonly name: string, readonly dmName: string }): Promise<void>
  submit(type: string, args: Readonly<Record<string, unknown>>): Promise<CommandKey>
  refuse(key: string): Promise<void>
  /** Moves the table to another of this PC's addresses: the QR's host. */
  listenOn(address: string): Promise<void>
  /** Opens again a campaign that did not open. */
  retry(): Promise<void>
  history(): Promise<HistoryEntry[]>
  /** The players' devices that may enter, as they are now. */
  devices(): Promise<MemberDevice[]>
  /** The monsters taken out of the order of the fight that is on. */
  removedMonsters(): Promise<RemovedMonster[]>
  /** Stops warning about the network the table listens on. */
  trustNetwork(): Promise<void>
  chooseBackupFolder(): Promise<void>
  /** Saves a backup where the DM says; false when they cancel. */
  backupNow(): Promise<boolean>
  /** Saves a backup to take to a server, and closes the campaign here; false when the DM cancels. */
  moveOut(): Promise<boolean>
  /** Opens here again a campaign that was taken to a server. */
  openHere(): Promise<void>
  /** Asks for a backup file and checks it; null when the DM cancels. */
  pickBackup(): Promise<PickedBackup | null>
  /** Replaces the campaign with the backup picked as `id`; the one replaced is kept beside it. */
  restoreBackup(id: string): Promise<void>
  /** The parsed pack files in effect. */
  packs(): Promise<unknown[]>
  /** Asks for a pack file and checks it; null when the DM cancels. */
  pickPack(): Promise<PickedPack | null>
  /** Adds the pack picked as `id`; the table reopens with it. */
  addPack(id: string): Promise<void>
  /** Takes an added pack out and reopens the table; the ids of the packs that need it when it cannot go. */
  removePack(id: string): Promise<string | null>
  onUpdate(listener: (snapshot: DeskSnapshot) => void): () => void
  /** A notification was clicked: the tab it is about. */
  onOpen(listener: (tab: 'requests' | 'join') => void): () => void
  /** The language of the tray menu and the notifications. */
  setLocale(locale: 'en' | 'it'): Promise<void>
}
