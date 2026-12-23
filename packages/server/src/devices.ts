// The devices of the players, from the log: the state knows whose each is, not its key nor when it came.
import { keyId, type CampaignState, type Fact, type PersonId } from '@twentide/core';
import type { MemberDevice } from './bridge.ts';

/** The accepted commands of `type` that name a device, each with its id. */
const naming = (facts: readonly Fact[], type: string) =>
  facts.flatMap(({ status, command, time }) => {
    const key = command?.args['device'];
    if (status !== 'accepted' || command?.type !== type || typeof key !== 'string') return [];
    const id = keyId(key);
    return id === null ? [] : [{ id, key, time, via: command.args['via'] }];
  });

const entryOf = ({ devices }: CampaignState, id: string) => (Object.hasOwn(devices, id) ? devices[id] : undefined);

/** Those that may enter now, the first admitted first. */
export function memberDevices(state: CampaignState, facts: readonly Fact[], isConnected: (id: string) => boolean): MemberDevice[] {
  // By id: an admission undone and given again is one device.
  const found = new Map<string, MemberDevice>();
  for (const { id, key, time, via } of naming(facts, 'admitDevice')) {
    const entry = entryOf(state, id);
    if (entry && !entry.revoked) found.set(id, { key, person: entry.person, admitted: time, byAccount: via === 'account', connected: isConnected(id) });
  }
  return [...found.values()];
}

/** Whether the DM revoked a device of `person`. A restore revokes them all, and says nothing about anyone. */
export const revokedByDm = (state: CampaignState, facts: readonly Fact[], person: PersonId): boolean =>
  naming(facts, 'revokeDevice').some(({ id }) => entryOf(state, id)?.person === person);
