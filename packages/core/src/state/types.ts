// The campaign state: plain JSON, records keyed by id.
import type { Arms } from './arms.ts';
import type { Json } from '../encoding/json.ts';
import type { CampaignId, Command, CommandKey, DeviceId, LogPoint, RuleId } from '../log/types.ts';
import type { AbilityKey, ContentId, Given } from '../rules/types.ts';

export type PersonId = string;
export type CharacterId = string;
export type CombatantId = string;
export type ItemInstanceId = string;
export type ResourceId = string;
export type TimerId = string;
export type EffectId = string;
export type CombatId = string;
export type EncounterId = string;

export type Role = 'dm' | 'player';
export type PermissionValue = 'yes' | 'no' | 'approval';
/** Whose thing a command touches: one's own character, another's, or the table's. */
export type Scope = 'mine' | 'others' | 'table';
/** The categories a matrix covers; `campaign` and `decide` are never in it. */
export type Category = 'play' | 'inventory' | 'acquire' | 'override' | 'spells' | 'build' | 'advance' | 'text' | 'combat' | 'world' | 'homebrew';
/** Whether a `no` on one's own character is a request to the DM; unset means `on`. */
export type RequestsValue = 'on' | 'off';
export type PermissionCells = { readonly [S in Scope]?: PermissionValue } & { readonly requests?: RequestsValue };
export type PermissionRow = { readonly [C in Category]?: PermissionCells };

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
  /** The `reveal` of a monster added without one; absent for `name`. The DM's alone. */
  readonly monsterReveal?: MonsterRevealSetting
  /** How characters advance; absent for levels, which the DM gives with nothing counted. */
  readonly advancement?: 'experience'
}

export type MonsterRevealSetting = 'hidden' | 'name' | 'band';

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
  /** Charges noted by hand, for an item whose packs count none. */
  readonly charges: number
  /** Charges spent of those the packs count: they stay with the item, whoever carries it. */
  readonly used: number
  /** Worn or held. */
  readonly equipped: boolean
  readonly attuned: boolean
  /** Of an item a feature made: it goes at that rest of who made it, whoever carries it. */
  readonly lasts?: { readonly until: 'shortRest' | 'longRest', readonly of: CharacterId }
}

export interface Coins {
  readonly cp: number
  readonly sp: number
  readonly ep: number
  readonly gp: number
  readonly pp: number
}

/** What the party holds and nobody has taken: every player sees it. */
export interface Stash {
  readonly inventory: Readonly<Record<ItemInstanceId, ItemInstance>>
  readonly coins: Coins
}

export type Die = 4 | 6 | 8 | 10 | 12;
export type RollKind = 'attack' | 'save' | 'check';

/** The 13 damage types of the rules. */
export const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic',
  'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const MODIFIER_TARGETS = ['ac', 'attack', 'damage', 'save', 'check', 'initiative', 'speed', 'spellAttack', 'spellDc', 'hpMax'] as const;

/** What an effect written by hand changes: a closed list of our own, never the engine's format. */
export type CustomChange =
  | { readonly kind: 'modifier', readonly target: (typeof MODIFIER_TARGETS)[number], readonly value: number }
  | { readonly kind: 'defense', readonly defense: 'resistance' | 'immunity' | 'vulnerability', readonly damage: DamageType }
  | { readonly kind: 'die', readonly die: Die, readonly sign: 1 | -1, readonly on: readonly RollKind[] };

export type EffectSource =
  | { readonly kind: 'entry', readonly entry: ContentId, readonly level?: number | undefined, readonly instance?: ItemInstanceId | undefined }
  | {
      readonly kind: 'die'
      readonly entry: ContentId
      readonly die: Die
      readonly sign: 1 | -1
      readonly on: readonly RollKind[]
      /** Used up by one roll (Bardic Inspiration). */
      readonly spent: boolean
    }
  | { readonly kind: 'custom', readonly name: string, readonly note: string, readonly changes: readonly CustomChange[] };

export type CreatureRef = { readonly character: CharacterId } | { readonly combatant: CombatantId };

/** A turn in a fight: its start or its end. */
export type TurnEdge = 'start' | 'end';

/** Something in effect on a character: a spell, a feature switched on, a die to roll, a ruling. */
export interface ActiveEffect {
  readonly source: EffectSource
  /** Who cast or gave it; null when no creature is behind it. */
  readonly cause: CreatureRef | null
  /** Who entered it, set by the table. */
  readonly addedBy: PersonId
  /** The casting it belongs to, on every target: the first of its effect ids. */
  readonly group: EffectId
  /** The cause's concentration that holds it. */
  readonly concentration: string | null
  readonly duration: { readonly rounds: number, readonly at: TurnEdge } | null
  /** Where the duration ends, once anchored in a fight; `turn` is null in a player's view when it is hidden. */
  readonly ends: { readonly combat: CombatId, readonly round: number, readonly turn: CombatantId | null, readonly at: TurnEdge } | null
  readonly lasts: 'shortRest' | 'longRest' | 'removed'
  /**
   * The giver's numbers the entry reads, set by the table on an effect on somebody else; null when no character gives it.
   * Absent when the entry reads none, on who gives it, and on an effect older than this field: the numbers are then
   * those of who has it.
   */
  readonly given?: Given | null
}

/** A value the DM forced, with what the derivation gave without active effects when it was set. */
export interface Override {
  readonly value: number
  readonly computed: number
  /** Why, as the DM wrote it; absent when none was given. */
  readonly note?: string
}

/** The spells of one class, as set members. */
export interface SpellSection {
  readonly cantrips: Readonly<Record<ContentId, Json>>
  /** Known spells, or a spellbook. */
  readonly known: Readonly<Record<ContentId, Json>>
  readonly prepared: Readonly<Record<ContentId, Json>>
}

export interface Character {
  readonly id: CharacterId
  readonly owner: PersonId | null
  /** A character of the story that nobody is to play. Without it, one with no owner is of the party and waits for a player. */
  readonly npc: boolean
  readonly rev: Readonly<Record<string, Rev>>
  /** Set while the character rests in the archive; absent otherwise. */
  readonly archived?: true

  readonly name: string
  readonly species: ContentId
  readonly background: ContentId | null
  readonly abilities: Readonly<Record<AbilityKey, number>>
  readonly classes: readonly CharacterClass[]
  readonly choices: Readonly<Record<string, Json>>
  /** What the DM granted besides: feats, features and traits, with why when a note was given. */
  readonly granted: Readonly<Record<ContentId, { readonly note?: string }>>
  /** By class. */
  readonly spells: Readonly<Record<ContentId, SpellSection>>
  readonly text: { readonly backstory: string, readonly notes: string, readonly appearance: string }
  readonly arms: Arms

  readonly hp: { readonly damage: number, readonly temp: number, readonly bonusMax: number }
  readonly deathSaves: { readonly successes: number, readonly failures: number }
  /** Hit dice spent since the last long rest, by die (`d8`). */
  readonly hitDice: { readonly used: Readonly<Record<string, number>> }
  readonly exhaustion: number
  readonly conditions: Readonly<Record<ContentId, { readonly source?: CombatantId }>>
  readonly slots: { readonly used: Readonly<Record<string, number>>, readonly pactUsed: number }
  /** `held`: the points of a counter filled in play, absent for the others. */
  readonly resources: Readonly<Record<ResourceId, { readonly used: number, readonly held?: number }>>
  /** `id` names one casting, so the effects it holds end with it. */
  readonly concentration: { readonly spell: ContentId, readonly id: string } | null
  readonly inspiration: number
  /** Experience points, kept in every campaign; read with `experienceOf`. */
  readonly experience: number
  /** The points a level added to the total because they were missing, by the level reached: they go when it is taken away. */
  readonly experienceLent: Readonly<Record<string, number>>
  readonly forms: { readonly active: ContentId | null }
  readonly inventory: Readonly<Record<ItemInstanceId, ItemInstance>>
  readonly coins: Coins
  readonly effects: Readonly<Record<EffectId, ActiveEffect>>
  /** By override key: `ac`, `save.dex`, `skill.<id>`... */
  readonly overrides: Readonly<Record<string, Override>>
}

export type Reveal = 'hidden' | 'name' | 'band' | 'full';

/** Null until it is entered. */
export type Initiative = number | null;

export type Combatant =
  | {
      readonly kind: 'character'
      readonly character: CharacterId
      readonly initiative: Initiative
      /** Read for a character marked `npc` alone, with `revealOf`: the others are always seen. */
      readonly reveal: Reveal
    }
  | {
      readonly kind: 'monster'
      /** Null for a monster the packs do not hold. */
      readonly monster: ContentId | null
      readonly name: string
      readonly initiative: Initiative
      /** Null: not known, and nothing is computed from it. */
      readonly ac: number | null
      readonly maxHp: number | null
      /** Between 0 and `maxHp`; not capped while `maxHp` is null. */
      readonly damage: number
      readonly conditions: Readonly<Record<ContentId, { readonly source?: CombatantId }>>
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
  readonly id: CombatId
  /** The encounter it was launched from; absent for a fight started on the spot. The DM's alone. */
  readonly encounter?: EncounterId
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

export interface CampaignState {
  readonly campaign: CampaignInfo
  readonly members: Readonly<Record<PersonId, Member>>
  readonly devices: Readonly<Record<DeviceId, DeviceEntry>>
  readonly permissions: PermissionMatrix
  readonly characters: Readonly<Record<CharacterId, Character>>
  readonly stash: Stash
  readonly world: World
  readonly combat: Combat | null
  readonly pending: Readonly<Record<CommandKey, Pending>>
}
