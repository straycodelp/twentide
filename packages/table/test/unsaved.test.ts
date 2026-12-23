// A command that cannot be saved on the device that gives it.
import { expect, it } from 'vitest';
import { commandKey, newClientState, SeededRandom, TableClient, type ClientState } from '@twentide/core';
import { CAMPAIGN, campaign, dmKey, entryOf, pub, tableKey, until } from './room.ts';

async function savingClient() {
  const { room: r, dm } = await campaign();
  await dm.close();
  const saves = { fail: false, gate: Promise.resolve(), last: null as ClientState | null };
  const client = new TableClient(newClientState(CAMPAIGN, pub(tableKey)), {
    key: dmKey,
    random: new SeededRandom(99),
    clock: r.clock,
    save: async (state) => {
      const { fail } = saves;
      await saves.gate;
      if (fail) throw new Error('the disk is full');
      saves.last = state;
    },
  });
  await r.join(client);
  await until(() => client.view !== null, 'the view');
  return { r, client, saves };
}

it('is not sent later: whoever gave it was told it failed', async () => {
  const { r, client, saves } = await savingClient();
  saves.fail = true;
  await expect(client.submit('renameCampaign', { name: 'Lost' })).rejects.toThrow('the disk is full');
  expect(client.state.outbox).toEqual([]);
  saves.fail = false;
  await client.close();
  await r.join(client);
  await r.accepted(client, 'renameCampaign', { name: 'Kept' });
  expect(saves.last?.outbox.map((e) => e.command.args)).toEqual([{ name: 'Kept' }]);
  expect(r.table.state.campaign.name).toBe('Kept');
});

it('is not sent by a connection made while it is being saved, and fails for whoever asks for it again', async () => {
  const { r, client, saves } = await savingClient();
  await client.close();
  await until(() => !client.connected, 'the end');
  let open = (): void => {};
  saves.gate = new Promise((done) => (open = done));
  saves.fail = true;
  const nonce = 'A'.repeat(22);
  const asked = [1, 2].map(() => client.submit('renameCampaign', { name: 'Lost' }, { nonce }));
  const failed = Promise.all(asked.map((a) => expect(a).rejects.toThrow('the disk is full')));
  await until(() => client.state.outbox.length === 1, 'the outbox');
  const key = commandKey((client.state.outbox[0] as ClientState['outbox'][number]).command);
  saves.fail = false;
  const joining = r.join(client);
  open();
  await joining;
  await failed;
  await r.accepted(client, 'renameCampaign', { name: 'Kept' });
  expect(entryOf(client, key)).toBeUndefined();
  expect(r.table.state.campaign.name).toBe('Kept');
});
