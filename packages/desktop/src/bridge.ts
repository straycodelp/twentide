// What the program's window may ask of the program, and what it is told.
import type { CommandKey, HistoryEntry, Reason, View } from '@twentide/core';
import type { JoinAlerts, WaitingRequest } from '@twentide/table';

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

/** A backup the DM picked, to confirm before it replaces the campaign. */
export interface PickedBackup {
  readonly name: string
  readonly lastChange: string | null
}

export interface DeskSnapshot {
  /** `damaged`: the campaign database cannot be read, and only a restore helps. */
  readonly phase: 'new' | 'open' | 'damaged' | 'newer'
  readonly campaign: { readonly id: string, readonly name: string } | null
  /** Join URLs to show as QR: the one the table listens on first, then the other addresses it could use. */
  readonly joinUrls: readonly string[]
  readonly view: View | null
  readonly outbox: readonly OutboxItem[]
  readonly waiting: readonly WaitingRequest[]
  readonly alerts: JoinAlerts
  /** The table listens on a network Windows calls public and the DM has not marked as trusted. */
  readonly publicNetwork: boolean
  readonly backup: BackupStatus
}

export interface CreatedCampaign {
  /** The recovery code, shown once and never stored. */
  readonly code: string
}

/** Exposed to the window as `window.twentide`. */
export interface DeskBridge {
  snapshot(): Promise<DeskSnapshot>
  create(input: { readonly name: string, readonly dmName: string }): Promise<CreatedCampaign>
  submit(type: string, args: Readonly<Record<string, unknown>>): Promise<CommandKey>
  refuse(key: string): Promise<void>
  /** Moves the table to another of this PC's addresses: the QR's host. */
  listenOn(address: string): Promise<void>
  history(): Promise<HistoryEntry[]>
  /** Stops warning about the network the table listens on. */
  trustNetwork(): Promise<void>
  chooseBackupFolder(): Promise<void>
  /** Saves a backup where the DM says; false when they cancel. */
  backupNow(): Promise<boolean>
  /** Asks for a backup file and checks it; null when the DM cancels. */
  pickBackup(): Promise<PickedBackup | null>
  /** Replaces the campaign with the backup picked last; the one replaced is kept beside it. */
  restoreBackup(): Promise<void>
  /** The parsed pack files of the program. */
  packs(): Promise<unknown[]>
  onUpdate(listener: (snapshot: DeskSnapshot) => void): () => void
  /** A notification was clicked: the tab it is about. */
  onOpen(listener: (tab: 'requests' | 'join') => void): () => void
  /** The language of the tray menu and the notifications. */
  setLocale(locale: 'en' | 'it'): Promise<void>
}

export const CHANNELS = {
  snapshot: 'twentide:snapshot',
  create: 'twentide:create',
  submit: 'twentide:submit',
  refuse: 'twentide:refuse',
  listenOn: 'twentide:listenOn',
  history: 'twentide:history',
  packs: 'twentide:packs',
  chooseBackupFolder: 'twentide:chooseBackupFolder',
  backupNow: 'twentide:backupNow',
  pickBackup: 'twentide:pickBackup',
  restoreBackup: 'twentide:restoreBackup',
  update: 'twentide:update',
  open: 'twentide:open',
  setLocale: 'twentide:setLocale',
  trustNetwork: 'twentide:trustNetwork',
} as const;
