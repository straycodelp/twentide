// The DM's device inside this program: it holds `act-as-dm` and reaches the table without the network.
import { srdEngine, newClientState, TableClient, toBase64Url, type ClientState, type Clock, type Command, type Json, type Random, type Storage } from '@twentide/core';
import type { Host } from './host.ts';

const STATE_KEY = 'dm-client';

/** The DM's device starts afresh, as one that never met the table. */
export const forgetDm = (storage: Storage): Promise<void> => storage.put(STATE_KEY, null);

export async function openDm(host: Host, ports: { readonly storage: Storage, readonly clock: Clock, readonly random: Random }): Promise<TableClient> {
  const { storage, clock, random } = ports;
  const { keys } = host;
  const saved = (await storage.get(STATE_KEY)) as unknown as ClientState | null;
  const client = new TableClient(saved ?? newClientState(host.record.id, toBase64Url(keys.table.publicKey)), {
    key: keys.dm,
    random,
    clock,
    save: (state) => storage.put(STATE_KEY, state as unknown as Json),
  });
  await client.connect(await host.connectLocal());
  return client;
}

/** The campaign's first command, once the DM's view has arrived. Null when the campaign already started. */
export async function startCampaign(dm: TableClient, host: Host, dmName: string): Promise<Command | null> {
  const view = dm.view;
  if (view?.kind !== 'dm') throw new Error('the DM view has not arrived');
  if (view.state.campaign.name !== '') return null;
  return dm.submit('createCampaign', {
    name: host.record.name,
    dmName,
    packs: host.packs,
    engine: srdEngine.version,
    roomSecret: host.record.roomSecret,
  });
}
