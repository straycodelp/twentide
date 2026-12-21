// Whose a device asking to join probably is.
import type { CampaignState, PersonId } from '@twentide/core';

const plain = (name: string): string => name.trim().toLocaleLowerCase();

/**
 * The one player with the name the device gave and no device admitted, as every player after a restore on another PC.
 * Only proposed: the name is what the device says of itself. Null when nobody fits, or more than one does.
 */
export function likelyPlayer({ members, devices }: Pick<CampaignState, 'members' | 'devices'>, name: string): PersonId | null {
  const admitted = new Set(Object.values(devices).filter((d) => !d.revoked).map((d) => d.person));
  const found = Object.entries(members).filter(([id, m]) => m.role === 'player' && !admitted.has(id) && plain(m.name) === plain(name));
  return found.length === 1 ? (found[0]?.[0] ?? null) : null;
}
