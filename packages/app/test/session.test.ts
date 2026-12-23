// The phone's session against the program's table, over its in-process connection.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { signingKeyFromSeed, toBase64Url, type ClientState, type Connection } from '@twentide/core';
import { createCampaign, Host, joinUrl, openDm, SqliteStorage, startCampaign, systemClock, systemRandom, unsealed, type PackFile } from '@twentide/server';
import type { DeviceStore } from '../src/player/device-store.ts';
import { parseHash, type Invitation } from '../src/player/join.ts';
import { PlayerSession } from '../src/player/session.ts';
import type { PageUpdates } from '../src/player/updates.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as { id: string, visibility: string };
const packs: PackFile[] = [{ id: srd.id, visibility: srd.visibility, json: srd }];

const until = async (check: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
};

/** What a phone keeps between runs. */
interface Kept {
  client: ClientState | null
  readonly packs: Map<string, Uint8Array>
}

function memoryStore(kept: Kept = { client: null, packs: new Map() }): DeviceStore {
  return {
    getPack: async (hash) => kept.packs.get(hash) ?? null,
    putPack: async (hash, bytes) => void kept.packs.set(hash, bytes),
    seed: async () => new Uint8Array(32).fill(7),
    renew: async () => {},
    invitation: async () => null,
    name: async () => null,
    saveInvitation: async () => {},
    client: async () => kept.client,
    saveClient: async (state) => {
      kept.client = state;
    },
  };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of cleanups.splice(0).toReversed()) await stop();
});

async function table() {
  const storage = new SqliteStorage(':memory:');
  await createCampaign(storage, { name: 'Keep', random: systemRandom, now: new Date(), sealer: unsealed });
  const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer: unsealed, code: 'test' });
  const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
  await until(() => dm.view !== null, 'the DM view');
  await startCampaign(dm, host, 'Sam');
  cleanups.push(async () => {
    await dm.close();
    await host.stop();
    storage.close();
  });
  const url = joinUrl('http://127.0.0.1/', host.joinPayload());
  const parsed = parseHash(new URL(url).hash);
  if (parsed.kind !== 'ok') throw new Error('the table made a bad invitation');
  return { host, dm, invitation: parsed.invitation as Invitation };
}

async function session(invitation: Invitation, connect: () => Promise<Connection>, store = memoryStore(), updates?: PageUpdates) {
  const opened = await PlayerSession.open(store, { invitation, name: 'Alice' }, { ports: { clock: systemClock, random: systemRandom, connect, ...(updates ? { updates } : {}) } });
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

  it('receives the packs of the campaign from the table, and keeps them for the next start', async () => {
    const { host, dm, invitation } = await table();
    const kept: Kept = { client: null, packs: new Map() };
    const phone = await session(invitation, () => host.connectLocal(), memoryStore(kept));
    await until(() => host.gateway.waiting.length === 1, 'the request');
    expect(phone.content).toBeNull();
    const person = toBase64Url(signingKeyFromSeed(new Uint8Array(32).fill(9)).publicKey);
    await dm.submit('addMember', { person, name: 'Alice' });
    await dm.submit('admitDevice', { device: host.gateway.waiting[0]!.key, person });
    await until(() => phone.content !== null, 'the content');
    expect(phone.content?.nameOf('srd52:species/human', 'en')).toBe('Human');
    expect(phone.content?.idsOfKind('class').length).toBeGreaterThan(0);
    expect(kept.packs.size).toBe(1);
    await phone.stop();

    // Offline: the stored packs are enough.
    const again = await session(invitation, async () => {
      throw new Error('unreachable');
    }, memoryStore(kept));
    await until(() => again.content !== null, 'the stored content');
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

  it('waits for a paused table, then reloads as its new build once nobody is typing', async () => {
    const { host, invitation } = await table();
    const connections: Connection[] = [];
    let typing = true;
    let checks = 0;
    let reloads = 0;
    const phone = await session(invitation, async () => {
      const connection = await host.connectLocal();
      connections.push(connection);
      return connection;
    }, memoryStore(), { available: async () => ++checks > 0, typing: () => typing, reload: () => void reloads++ });
    await until(() => phone.status === 'online', 'the first connection');
    // A page that has just loaded is the table's own build.
    expect(checks).toBe(0);

    await host.gateway.pause();
    await until(() => phone.paused, 'the pause');
    await until(() => phone.status === 'updating', 'the new build');
    expect(phone.accepts).toBe(true);
    await new Promise((done) => setTimeout(done, 700));
    expect(reloads).toBe(0);
    typing = false;
    await until(() => reloads === 1, 'the reload');
    expect(connections).toHaveLength(1);
  });
});
