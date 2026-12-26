// View types.
import type { Arms } from '../state/arms.ts';
import type { CommandKey, LogPoint, Reason, RuleId } from '../log/types.ts';
import type { ConcentrationSave } from '../pipeline/types.ts';
import type { DerivedSheet } from '../rules/types.ts';
import type {
  CampaignState,
  Character,
  CharacterId,
  CombatantId,
  CreatureRef,
  CombatId,
  Initiative,
  PendingWhy,
  PermissionRow,
  PersonId,
  Role,
  Stash,
  Timer,
  TimerId,
  Visibility,
} from '../state/types.ts';
import type { ContentId } from '../rules/types.ts';
import type { NoteId, NoteText } from '../state/journal.ts';

/** Who receives the view, and whether a session is open (which visibility setting applies). */
export interface Viewer {
  readonly person: PersonId
  readonly isDm: boolean
  readonly session: 'open' | 'closed'
}

/** What the table adds to the state: derived sheets, the table clock, the pack ids players may see. */
export interface ViewContext {
  readonly at: LogPoint | null
  readonly time: number
  /** For a player, those of `seenState`: the true ones would give away an item not identified. */
  readonly derived: Readonly<Record<CharacterId, DerivedSheet>>
  /** The ids of the campaign's packs whose visibility is `players`. */
  readonly playerPacks: ReadonlySet<string>
  /** The viewer's recent history, already filtered for them (`recentHistory`); empty when absent. */
  readonly history?: RecentHistory
}

export interface PlayerVisibleSettings {
  /** The viewer's own row of the matrix, every cell filled; `requests` only where it is off. */
  readonly permissions: PermissionRow
  readonly houseRules: readonly RuleId[]
  readonly visibility: Visibility
  readonly conflictWinner: 'player' | 'dm' | 'ask'
  /** Absent when the DM gives the levels. */
  readonly advancement?: 'experience'
}

export interface CharacterSummary {
  readonly id: CharacterId
  readonly name: string
  readonly owner: PersonId | null
  readonly species: ContentId
  readonly classes: readonly { readonly class: ContentId, readonly levels: number }[]
  readonly arms: Arms
  readonly hp?: { readonly current: number, readonly max: number, readonly temp: number }
  /** At 0 hit points, or dead. */
  readonly life?: Life
  readonly ac?: number
  readonly conditions?: readonly ContentId[]
  readonly concentration?: ContentId | null
  /** What is in effect on it: an entry, or the name of an effect written by hand. */
  readonly effects?: readonly { readonly entry: ContentId | null, readonly name: string | null }[]
  readonly slots?: Readonly<Record<string, { readonly used: number, readonly max: number }>>
}

/** How a character at 0 hit points is: `stable` after three successes. */
export type Life = 'dying' | 'stable' | 'dead';

/** How hurt a monster looks, from the hit points left: `hurt` while more than half, `bloodied` at half or less. */
export type Band = 'unhurt' | 'hurt' | 'bloodied' | 'down';

/**
 * A character in a fight. One nobody plays carries its `name`, since players receive nothing else of it; one marked `npc`
 * also what a monster shows.
 */
export interface CharacterInFight {
  readonly kind: 'character'
  readonly character: CharacterId
  readonly initiative: Initiative
  readonly name?: string
  readonly down?: boolean
  readonly conditions?: readonly ContentId[]
  readonly band?: Band
}

/**
 * A monster from `name` up: its name, initiative, conditions (ids alone) and whether it is down. `band` from `band` up,
 * when its hit points are known; `hp` and `entry` with `full`.
 */
export type MonsterView = {
  readonly kind: 'monster'
  readonly name: string
  readonly initiative: Initiative
  readonly down: boolean
  readonly conditions: readonly ContentId[]
  readonly band?: Band
  readonly hp?: { readonly current: number, readonly max: number }
  readonly entry?: ContentId
};

export interface CombatView {
  /** Random: it says nothing about the fight, and commands name it. */
  readonly id: CombatId
  readonly round: number
  readonly turn: CombatantId | 'hidden' | null
  readonly order: readonly CombatantId[]
  readonly combatants: Readonly<Record<CombatantId, CharacterInFight | MonsterView>>
  readonly timers: Readonly<Record<TimerId, Timer>>
}

export interface PendingView {
  readonly command: CommandKey
  readonly type: string
  readonly args: Readonly<Record<string, unknown>>
  readonly author: PersonId | null
  readonly why: readonly PendingWhy[]
  readonly exceptions?: readonly RuleId[]
  readonly at: LogPoint
}

export interface PlayerView {
  readonly kind: 'player'
  readonly at: LogPoint | null
  readonly time: number
  readonly campaign: {
    readonly id: string
    readonly name: string
    readonly settings: PlayerVisibleSettings
    readonly packs: Readonly<Record<string, string>>
    readonly roomSecret: string
  }
  readonly me: { readonly person: PersonId, readonly role: Role, readonly characters: readonly CharacterId[] }
  readonly members: Readonly<Record<PersonId, { readonly name: string, readonly role: Role }>>
  readonly characters: Readonly<Record<CharacterId, Character | CharacterSummary>>
  /** The party's: its items as they look until identified. */
  readonly stash: Stash
  /** The entries of the DM's journal revealed to the players. */
  readonly journal: Readonly<Record<NoteId, NoteText>>
  readonly combat: CombatView | null
  readonly pending: Readonly<Record<CommandKey, PendingView>>
  /** The last entries of the open session; older ones are asked for. */
  readonly history: RecentHistory
}

/** The DM's view: the whole state and every derived sheet. */
export interface DmView {
  readonly kind: 'dm'
  readonly at: LogPoint | null
  readonly time: number
  readonly state: CampaignState
  readonly derived: Readonly<Record<CharacterId, DerivedSheet>>
}

export type View = PlayerView | DmView;

export interface CommandResult {
  readonly command: CommandKey
  readonly status: 'accepted' | 'rejected' | 'pending'
  readonly reasons?: readonly Reason[]
  readonly exceptions?: readonly RuleId[]
  readonly at: LogPoint
}

export interface HistoryTarget {
  readonly target: CreatureRef
  readonly amount: number
  /** A monster's name, for the DM, read from the fight it belonged to; the fight may be over. */
  readonly name?: string
}

/** When in a fight something happened: round 0 while the order is made. */
export interface HistoryTurn {
  readonly fight: string
  readonly round: number
  /** Whose turn it was; absent before the first, and for one the viewer may not know. A name the viewer may not read is left out. */
  readonly of?: { readonly character?: CharacterId, readonly name?: string }
}

export interface HistoryEntry {
  readonly at: LogPoint
  readonly time: number
  readonly author: PersonId | 'table'
  readonly type: string
  readonly summary: Readonly<Record<string, string | number>>
  /** Absent outside a fight. */
  readonly turn?: HistoryTurn
  /** The targets of a command on several creatures, each with its amount; only those the viewer sees. */
  readonly targets?: readonly HistoryTarget[]
  /** The saves the damage asks for, of the characters the viewer plays (all of them for the DM). */
  readonly saves?: readonly ConcentrationSave[]
  /** The DM's only: the rules it broke that the table does without. */
  readonly waived?: readonly RuleId[]
  readonly status: 'accepted' | 'rejected' | 'pending'
  readonly undoable: boolean
  /** What `undo` takes for this entry; only when it is undoable. */
  readonly command?: CommandKey
}

/** Entries by `epoch:seq`, so that a new one is a small patch. */
export type RecentHistory = Readonly<Record<string, HistoryEntry>>;
