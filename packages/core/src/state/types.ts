// The campaign state: plain JSON, records keyed by id.
import type { Json } from '../encoding/json.ts';
import type { CampaignId, Command, CommandKey, DeviceId, LogPoint, RuleId } from '../log/types.ts';
import type { AbilityKey, ContentId } from '../rules/types.ts';

export type PersonId = string;
export type CharacterId = string;
export type CombatantId = string;
export type ItemInstanceId = string;
export type ResourceId = string;
export type TimerId = string;

export type Role = 'dm' | 'player';
export type PermissionValue = 'yes' | 'no' | 'approval';
/** Whose thing a command touches: one's own character, another's, or the table's. */
export type Scope = 'mine' | 'others' | 'table';
/** The categories a matrix covers; `campaign` and `decide` are never in it. */
export type Category = 'play' | 'inventory' | 'spells' | 'build' | 'advance' | 'text' | 'combat' | 'world' | 'homebrew';
export type PermissionRow = { readonly [C in Category]?: { readonly [S in Scope]?: PermissionValue } };

export interface PermissionMatrix {
  readonly table: PermissionRow
  /** Optional override per player. */
  readonly players: Readonly<Record<PersonId, PermissionRow>>
}

/** What players see of each other, during a session and outside one. */
export interface Visibility {
  readonly during: 'none' | 'summary' | 'summary+resources'
  readonly outside: 'none' | 'summary'
}

export interface CampaignSettings {
  readonly visibility: Visibility
  readonly conflictWinner: 'player' | 'dm' | 'ask'
}

export interface CampaignInfo {
  readonly id: CampaignId
  readonly name: string
  /** Pack hashes pinned for this epoch. */
  readonly packs: Readonly<Record<string, string>>
  readonly engine: string
  readonly settings: CampaignSettings
  /** A rule exception the DM turned into a setting (`setHouseRule`): true per rule id. */
  readonly houseRules: Readonly<Record<RuleId, Json>>
  readonly roomSecret: string
}

export interface Member {
  readonly name: string
  readonly role: Role
}

export interface DeviceEntry {
  readonly person: PersonId
  readonly revoked?: boolean
}

/** The last write of a written field. */
export interface Rev {
  readonly at: LogPoint
  readonly by: PersonId
}

export interface CharacterClass {
  readonly class: ContentId
  readonly subclass: ContentId | null
  readonly levels: number
  /** Hit points gained at each level, rolled or average. */
  readonly hpRolls: readonly number[]
}

export interface ItemInstance {
  readonly entry: ContentId
  /** What the owner sees until the item is identified. */
  readonly shownAs: ContentId | null
  readonly quantity: number
  readonly charges: number
  readonly attuned: boolean
}

export interface Character {
  readonly id: CharacterId
  readonly owner: PersonId | null
  readonly rev: Readonly<Record<string, Rev>>

  readonly name: string
  readonly species: ContentId
  readonly background: ContentId | null
  readonly abilities: Readonly<Record<AbilityKey, number>>
  readonly classes: readonly CharacterClass[]
  readonly choices: Readonly<Record<string, Json>>
  readonly spells: { readonly known: Readonly<Record<ContentId, Json>>, readonly prepared: Readonly<Record<ContentId, Json>> }
  readonly text: { readonly backstory: string, readonly notes: string, readonly appearance: string }

  readonly hp: { readonly damage: number, readonly temp: number, readonly bonusMax: number }
  readonly deathSaves: { readonly successes: number, readonly failures: number }
  /** Hit dice spent since the last long rest, by die (`d8`). */
  readonly hitDice: { readonly used: Readonly<Record<string, number>> }
  readonly exhaustion: number
  readonly conditions: Readonly<Record<ContentId, { readonly source?: CombatantId }>>
  readonly slots: { readonly used: Readonly<Record<string, number>>, readonly pactUsed: number }
  readonly resources: Readonly<Record<ResourceId, { readonly used: number }>>
  readonly concentration: { readonly spell: ContentId, readonly since: Rev } | null
  readonly inspiration: number
  readonly forms: { readonly active: ContentId | null }
  readonly inventory: Readonly<Record<ItemInstanceId, ItemInstance>>
  readonly coins: { readonly cp: number, readonly sp: number, readonly ep: number, readonly gp: number, readonly pp: number }
}

export type Reveal = 'hidden' | 'name' | 'band' | 'full';

export type Combatant =
  | { readonly kind: 'character', readonly character: CharacterId, readonly initiative: number }
  | {
      readonly kind: 'monster'
      readonly monster: ContentId
      readonly name: string
      readonly initiative: number
      readonly damage: number
      readonly conditions: Readonly<Record<ContentId, Json>>
      readonly reveal: Reveal
    };

export interface Timer {
  readonly label: string
  readonly seconds: number
  readonly elapsed: number
  /** Table clock when it last started, null while paused. */
  readonly runningSince: number | null
}

export interface Combat {
  readonly round: number
  readonly turn: CombatantId | null
  readonly order: readonly CombatantId[]
  readonly combatants: Readonly<Record<CombatantId, Combatant>>
  readonly timers: Readonly<Record<TimerId, Timer>>
}

/** DM-owned: notes, prepared encounters, homebrew. */
export type World = Readonly<Record<string, Json>>;

export type PendingWhy = 'permission' | 'rules' | 'version' | 'conflict';

/** A command waiting for the DM's decision. */
export interface Pending {
  readonly command: Command
  readonly why: readonly PendingWhy[]
  readonly exceptions?: readonly RuleId[]
  readonly at: LogPoint
}

/** Sorted, disjoint ranges of the counters recorded for a device. */
export type DedupMark = readonly (readonly [number, number])[];

export interface CampaignState {
  readonly campaign: CampaignInfo
  readonly members: Readonly<Record<PersonId, Member>>
  readonly devices: Readonly<Record<DeviceId, DeviceEntry>>
  readonly permissions: PermissionMatrix
  readonly characters: Readonly<Record<CharacterId, Character>>
  readonly world: World
  readonly combat: Combat | null
  readonly pending: Readonly<Record<CommandKey, Pending>>
  readonly dedup: Readonly<Record<DeviceId, DedupMark>>
}
