/** What the DM's screens have only when the campaign is on a server; absent in the PC program. */
export interface ServerDesk {
  /** Replaces the link that asks to join. */
  newInvitation(): Promise<void>
}
