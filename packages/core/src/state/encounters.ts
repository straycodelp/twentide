// The encounters the DM prepares, kept in the world by id.
import type { ContentId } from '../rules/types.ts';
import type { CampaignState, CharacterId, EncounterId, Reveal } from './types.ts';

/** Some copies of one monster, as they will enter the fight. */
export interface EncounterMonster {
  readonly name: string
  /** Null for a monster the packs do not hold. */
  readonly monster: ContentId | null
  readonly count: number
  /** Null: not known. Each copy enters the fight with them. */
  readonly ac: number | null
  readonly maxHp: number | null
  readonly reveal: Exclude<Reveal, 'full'>
}

/** A character of the DM's who takes part. By the launch it may be archived, or given to a player. */
export interface EncounterCharacter {
  readonly character: CharacterId
  readonly reveal: Exclude<Reveal, 'full'>
}

/** What the world keeps under an encounter's id. */
export interface StoredEncounter {
  readonly name: string
  readonly monsters: readonly EncounterMonster[]
  readonly characters: readonly EncounterCharacter[]
  /** A fight launched from it has ended; absent until then. */
  readonly concluded?: true
}

export interface Encounter extends StoredEncounter {
  readonly id: EncounterId
}

const PREFIX = 'enc_';

/** Only `prepareEncounter` writes under this prefix, and it validates what it writes. */
export function encounterOf(state: CampaignState, id: EncounterId): Encounter | null {
  if (!id.startsWith(PREFIX) || !Object.hasOwn(state.world, id)) return null;
  return { id, ...(state.world[id] as unknown as StoredEncounter) };
}

/** Every encounter, by name. */
export function encountersOf(state: CampaignState): Encounter[] {
  return Object.keys(state.world)
    .flatMap((id) => encounterOf(state, id) ?? [])
    .toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1));
}
