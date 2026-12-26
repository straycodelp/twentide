// The DM's characters of the story, apart from the party.
import { isNpc, type CampaignState, type Character, type Encounter, type EncounterCharacter } from '@twentide/core';

/** The party first, those waiting for a player with it, then the characters nobody plays. */
export const apart = (characters: readonly Character[]): { readonly party: readonly Character[], readonly npcs: readonly Character[] } => ({
  party: characters.filter((c) => !isNpc(c)),
  npcs: characters.filter(isNpc),
});

export interface Entering {
  readonly ready: readonly (EncounterCharacter & { readonly name: string })[]
  /** The names of those who stay out: archived, or given to a player, since the encounter was prepared. */
  readonly out: readonly string[]
}

/** Which characters of an encounter would enter the fight now. */
export function enteringOf(characters: CampaignState['characters'], encounter: Pick<Encounter, 'characters'>): Entering {
  const found = encounter.characters.flatMap((e) => {
    const c = characters[e.character];
    return c ? [{ ...e, name: c.name, enters: isNpc(c) && !c.archived }] : [];
  });
  return {
    ready: found.filter((e) => e.enters).map(({ enters: _enters, ...e }) => e),
    out: found.filter((e) => !e.enters).map((e) => e.name),
  };
}
