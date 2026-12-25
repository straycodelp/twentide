// The devices of the players, from the log: the state knows whose each is, not its key nor when it came.
import { keyId, type CampaignState, type Fact, type PersonId } from '@twentide/core';
import type { MemberDevice } from './bridge.ts';

type Facts = AsyncIterable<Fact>;

/** The accepted commands of `type` that name a device, each with its id. */
async function* naming(facts: Facts, type: string) {
  for await (const { status, command, time } of facts) {
    const key = command?.args['device'];
    if (status !== 'accepted' || command?.type !== type || typeof key !== 'string') continue;
    const id = keyId(key);
    if (id !== null) yield { id, key, time, via: command.args['via'] };
  }
}

const entryOf = ({ devices }: CampaignState, id: string) => (Object.hasOwn(devices, id) ? devices[id] : undefined);

/** Those that may enter now, the first admitted first. */
export async function memberDevices(state: CampaignState, facts: Facts, isConnected: (id: string) => boolean): Promise<MemberDevice[]> {
  // By id: an admission undone and given again is one device.
  const found = new Map<string, MemberDevice>();
  for await (const { id, key, time, via } of naming(facts, 'admitDevice')) {
    const entry = entryOf(state, id);
    if (entry && !entry.revoked) found.set(id, { key, person: entry.person, admitted: time, byAccount: via === 'account', connected: isConnected(id) });
  }
  return [...found.values()];
}

/** Whether the DM revoked a device of `person`. A restore revokes them all, and says nothing about anyone. */
export async function revokedByDm(state: CampaignState, facts: Facts, person: PersonId): Promise<boolean> {
  for await (const { id } of naming(facts, 'revokeDevice')) if (entryOf(state, id)?.person === person) return true;
  return false;
}
