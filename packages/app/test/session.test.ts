// The phone's session against the program's table, over its in-process connection.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { type ClientState, type Connection } from '@twentide/core';
import { createCampaign, Host, openDm, SqliteStorage, startCampaign, systemClock, systemRandom, type PackFile } from '@twentide/server';
import type { DeviceStore } from '../src/player/device-store.ts';
import { parseHash, type Invitation } from '../src/player/join.ts';
import { PlayerSession } from '../src/player/session.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1.twentide.json', import.meta.url), 'utf8')) as { id: string, visibility: string };
const packs: PackFile[] = [{ id: srd.id, visibility: srd.visibility, json: srd }];

const until = async (check: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
};

function memoryStore(): DeviceStore {
  let client: ClientState | null = null;
  return {
    seed: async () => new Uint8Array(32).fill(7),
    invitation: async () => null,
    saveInvitation: async () => {},
    client: async () => client,
    saveClient: async (state) => {
      client = state;
    },
  };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of cleanups.splice(0).toReversed()) await stop();
});

async function table() {
  const storage = new SqliteStorage(':memory:');
  await createCampaign(storage, { name: 'Keep', random: systemRandom, now: new Date() });
  const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, code: 'test', appDir: null, port: 0, listen: '127.0.0.1' });
  const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
  await until(() => dm.view !== null, 'the DM view');
  await startCampaign(dm, host, 'Sam');
  cleanups.push(async () => {
    await dm.close();
    await host.stop();
    storage.close();
  });
  const url = host.joinUrls(['127.0.0.1'])[0] as string;
  const parsed = parseHash(new URL(url).hash);
  if (parsed.kind !== 'ok') throw new Error('the table made a bad invitation');
  return { host, invitation: parsed.invitation as Invitation };
}

async function session(invitation: Invitation, connect: () => Promise<Connection>) {
  const opened = await PlayerSession.open(memoryStore(), { invitation, name: 'Alice' }, { ports: { clock: systemClock, random: systemRandom, connect } });
  cleanups.push(() => opened.stop());
  return opened;
}

describe('the phone session', () => {
  it('asks to join and waits with the code the DM sees', async () => {
    const { host, invitation } = await table();
    const phone = await session(invitation, () => host.connectLocal());
    await until(() => phone.client.admission === 'waiting', 'waiting');
    await until(() => host.gateway.waiting.length === 1, 'the request');
    expect(phone.status).toBe('online');
    expect(host.gateway.waiting[0]).toMatchObject({ name: 'Alice', code: phone.client.code });
    expect(invitation.campaign.name).toBe('Keep');
  });

  it('does not ask again by itself after the DM refuses', async () => {
    const { host, invitation } = await table();
    const phone = await session(invitation, () => host.connectLocal());
    await until(() => host.gateway.waiting.length === 1, 'the request');
    host.gateway.refuse(host.gateway.waiting[0]!.key);
    await until(() => phone.status === 'refused', 'the refusal');
    await new Promise((done) => setTimeout(done, 1500));
    expect(host.gateway.waiting).toEqual([]);
  });

  it('asks again after losing the connection while waiting', async () => {
    const { host, invitation } = await table();
    const connections: Connection[] = [];
    const phone = await session(invitation, async () => {
      const connection = await host.connectLocal();
      connections.push(connection);
      return connection;
    });
    await until(() => host.gateway.waiting.length === 1, 'the request');
    await connections[0]?.close();
    await until(() => connections.length === 2 && phone.client.admission === 'waiting' && phone.client.connected, 'the second request');
    expect(phone.status).toBe('online');
    await until(() => host.gateway.waiting.length === 1, 'the request again');
  });

  it('keeps trying while the table is not reachable', async () => {
    const { invitation } = await table();
    let attempts = 0;
    const phone = await session(invitation, async () => {
      attempts++;
      throw new Error('unreachable');
    });
    await until(() => attempts >= 2, 'a second attempt');
    expect(phone.status).not.toBe('online');
  });
});
