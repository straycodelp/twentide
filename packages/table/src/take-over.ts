// A campaign restored under new keys: what its first epoch there changes, in the fact that starts it, so the log says
// it and no connection finds the state halfway.
import { keyId, type CampaignState, type Effect, type Json, type Key } from '@twentide/core';

export interface TakeOver {
  /** The key of the DM's device at this table. */
  readonly dm: Key
  readonly roomSecret: string
}

/**
 * The devices of the old table are revoked, not removed: the history still says whose commands were whose. The DM's new
 * device is tied to the person the DM already is, or the new authority would make them a stranger to their own campaign.
 */
export function takeOverEffects({ campaign, members, devices }: CampaignState, { dm, roomSecret }: TakeOver): Effect[] {
  const device = keyId(dm);
  const person = Object.keys(members).find((id) => members[id]?.role === 'dm');
  // A campaign with no DM has not started: its first command sets all of this.
  if (person === undefined || device === null) return [];
  const revoked = Object.entries(devices)
    .filter(([, entry]) => !entry.revoked)
    .map(([id, entry]): Effect => ({ op: 'set', path: ['devices', id], value: { ...entry, revoked: true }, prev: entry as unknown as Json }));
  return [
    ...revoked,
    { op: 'put', path: ['devices', device], value: { person }, prev: null },
    { op: 'set', path: ['campaign', 'roomSecret'], value: roomSecret, prev: campaign.roomSecret },
  ];
}
