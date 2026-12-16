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

export interface DeskSnapshot {
  readonly phase: 'new' | 'open'
  readonly campaign: { readonly id: string, readonly name: string } | null
  /** Join URLs to show as QR: the one the table listens on first, then the other addresses it could use. */
  readonly joinUrls: readonly string[]
  readonly view: View | null
  readonly outbox: readonly OutboxItem[]
  readonly waiting: readonly WaitingRequest[]
  readonly alerts: JoinAlerts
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
  /** The parsed pack files of the program. */
  packs(): Promise<unknown[]>
  onUpdate(listener: (snapshot: DeskSnapshot) => void): () => void
}

export const CHANNELS = {
  snapshot: 'twentide:snapshot',
  create: 'twentide:create',
  submit: 'twentide:submit',
  refuse: 'twentide:refuse',
  listenOn: 'twentide:listenOn',
  history: 'twentide:history',
  packs: 'twentide:packs',
  update: 'twentide:update',
} as const;
