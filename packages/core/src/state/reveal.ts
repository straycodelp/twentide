// Who is a character of the story, and how much of a combatant the players see.
import type { CampaignState, Character, CharacterId, Combatant, Reveal } from './types.ts';

/** Marked, and played by nobody: an undo may give an owner back to one marked since. */
export const isNpc = (c: Pick<Character, 'npc' | 'owner'> | undefined): boolean => c !== undefined && c.npc && c.owner === null;

export const isNpcId = (characters: CampaignState['characters'], id: CharacterId): boolean => Object.hasOwn(characters, id) && isNpc(characters[id]);

/** A monster's and a marked character's own; null for a character of the party, who is seen as the visibility setting says. */
export function revealOf(characters: CampaignState['characters'], c: Combatant): Reveal | null {
  if (c.kind === 'monster') return c.reveal;
  return isNpcId(characters, c.character) ? c.reveal : null;
}
