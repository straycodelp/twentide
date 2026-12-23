/** What the DM's screens have only when the campaign is on a server; absent in the PC program. */
export interface ServerDesk {
  /** The account of the DM. */
  readonly email: string
  /** Replaces the link that asks to join. */
  newInvitation(): Promise<void>
  /** A new device of a player's account enters without asking the DM. */
  readonly admitsKnown: boolean
  admitKnown(admit: boolean): Promise<void>
}
