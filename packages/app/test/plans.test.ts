// The plan of an account over the real service: what it stops, what goes on, and a change while a table is open.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DATABASE_FILE, NO_LIMITS, PLAY_ROOM, ServiceDatabase, type Plan } from '../../server/src/service/index.ts';
import type { RemoteBridge } from '../src/dm/remote-bridge.ts';
import { newCharacter, newOperation, online, TestService, type Device, type Dm } from './service-dm.ts';

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;

/** A pack of about `size` bytes that nothing makes smaller. */
const packOf = (version: string, size = 0): Uint8Array => new TextEncoder().encode(JSON.stringify({
  kind: 'pack', format: 1, id: 'table', version, title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['it'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: { 'table:species/mothfolk': { kind: 'species', text: { it: { name: 'Falene', text: randomBytes(Math.ceil(size / 2)).toString('hex') } }, data: {} } },
}));

let running: TestService;
beforeAll(async () => {
  running = await TestService.start();
}, 60_000);
afterAll(() => running.stop());

/** What the operator does, from beside the service. */
function give(email: string, plan: Partial<Plan>): void {
  const beside = new ServiceDatabase(join(running.dir, DATABASE_FILE));
  try {
    beside.plans.give(beside.accounts.invite(email).id, { ...NO_LIMITS, ...plan });
  } finally {
    beside.close();
  }
}

/** What the record says of an account, `action: detail`. */
function recorded(email: string, ...actions: readonly string[]): string[] {
  const beside = new ServiceDatabase(join(running.dir, DATABASE_FILE));
  try {
    return beside.accounts.events({ since: 0, account: beside.accounts.invite(email).id }).filter((e) => actions.includes(e.action)).map((e) => `${e.action} ${e.detail ?? ''}`.trim());
  } finally {
    beside.close();
  }
}

const folderOf = ({ slug }: Dm): string => join(running.dir, 'campaigns', slug);
const readOnly = async (bridge: RemoteBridge): Promise<unknown> => (await bridge.snapshot()).readOnly;

/** The service looks at the plans every tenth of a second here, and what the DM sees does not say the limit of players. */
const followed = (): Promise<void> => new Promise((done) => setTimeout(done, 500));

/** Submits, and gives the reason the table did not take it, or its status. */
async function outcome(bridge: RemoteBridge, type: string, args: Record<string, unknown>): Promise<string> {
  const key = await bridge.submit(type, args);
  return vi.waitFor(async () => {
    const item = (await bridge.snapshot()).outbox.find((i) => i.command === key);
    if (!item || item.status === 'sent') throw new Error('no answer');
    return item.dropped ?? item.status;
  }, { timeout: 20_000, interval: 5 });
}

async function openTable(email: string, device: Device = {}): Promise<{ readonly dm: Dm, readonly bridge: RemoteBridge }> {
  const dm = await running.newDm(email);
  const { bridge } = running.screens(dm, device);
  await online(bridge);
  return { dm, bridge };
}

describe('a plan over the service', () => {
  it('stops at its players, and lets another in when one leaves', async () => {
    const { bridge } = await openTable('players@example.com');
    give('players@example.com', { players: 2 });
    const [a, b, c] = ['a', 'b', 'c'].map(() => randomBytes(16).toString('base64url')) as [string, string, string];
    await followed();
    expect(await outcome(bridge, 'addMember', { person: a, name: 'A' })).toBe('accepted');
    expect(await outcome(bridge, 'addMember', { person: b, name: 'B' })).toBe('accepted');
    expect(await outcome(bridge, 'addMember', { person: c, name: 'C' })).toBe('playersLimit');
    await vi.waitFor(() => expect(recorded('players@example.com', 'refused')).toEqual(['refused addMember: playersLimit']));
    // Fewer than there are: they stay.
    give('players@example.com', { players: 1 });
    await followed();
    const { view } = await bridge.snapshot();
    expect(view?.kind === 'dm' && Object.values(view.state.members)).toHaveLength(3);
    give('players@example.com', { players: 2 });
    await followed();
    expect(await outcome(bridge, 'removeMember', { person: a })).toBe('accepted');
    expect(await outcome(bridge, 'addMember', { person: c, name: 'C' })).toBe('accepted');
  });

  it('that ends leaves the open table going; opened after, the campaign is read and saved, until the plan goes on', async () => {
    const email = 'ends@example.com';
    const device: Device = {};
    const { dm, bridge } = await openTable(email, device);
    give(email, { until: Date.now() - DAY_MS });
    // The plan had ended before this opening.
    await vi.waitFor(async () => expect(await readOnly(bridge)).toBe('lapsed'));
    expect(await outcome(bridge, 'setSetting', { key: 'conflictWinner', value: 'dm' })).toBe('readOnly');
    expect(await outcome(bridge, 'addMember', { person: randomBytes(16).toString('base64url'), name: 'A' })).toBe('readOnly');
    expect(await bridge.history()).not.toHaveLength(0);
    await bridge.backupNow();
    expect(device.backup?.length).toBeGreaterThan(10_000);
    const sent = await running.file(dm, 'backup', device.backup);
    expect([sent.status, await sent.json()]).toEqual([403, { error: 'lapsed' }]);
    const refused = await running.post('campaigns', { operation: newOperation(), name: 'More', dmName: 'Sam' }, dm.cookie);
    expect([refused.status, await refused.json()]).toEqual([403, { error: 'lapsed' }]);
    give(email, { until: Date.now() + DAY_MS });
    await vi.waitFor(async () => expect(await readOnly(bridge)).toBeNull());
    await newCharacter(bridge);
    // Now it ends with the table open.
    give(email, { until: Date.now() + 300 });
    await new Promise((done) => setTimeout(done, 1000));
    const { plan } = (await (await running.account(dm.cookie)).json()) as { plan: { lapsed: boolean } };
    expect([plan.lapsed, await readOnly(bridge)]).toEqual([true, null]);
    await newCharacter(bridge);
    expect(recorded(email, 'refused', 'readOnly', 'writable')).toEqual([
      'readOnly lapsed', 'refused setSetting: readOnly', 'refused addMember: readOnly', 'refused backup: lapsed', 'refused createCampaign: lapsed', 'writable',
    ]);
    // Once a day, however often it is looked at.
    expect(recorded(email, 'usage')).toEqual([expect.stringMatching(/^usage campaigns=1 space=\d+MB$/)]);
  });

  it('has room for what fits, and gets back that of a pack replaced or taken out', async () => {
    const email = 'space@example.com';
    const device: Device = {};
    const { dm, bridge } = await openTable(email, device);
    const db = join(folderOf(dm), 'campaign.db');
    const add = async (pack: Uint8Array): Promise<void> => {
      device.pack = pack;
      const picked = await bridge.pickPack();
      if (picked?.problem !== null) throw new Error(`not picked: ${picked?.problem}`);
      await bridge.addPack(picked.id);
    };
    const before = statSync(db).size;
    await add(packOf('1.0.0', 6 * MB));
    await add(packOf('1.1.0', 6 * MB));
    expect(statSync(db).size).toBeLessThan(before + 7 * MB);
    give(email, { space: 12 * MB });
    const big = await running.file(dm, 'pack', packOf('1.2.0', 8 * MB));
    expect([big.status, await big.json()]).toEqual([403, { error: 'space' }]);
    expect((await running.file(dm, 'pack', new TextEncoder().encode('no pack'))).status).toBe(200);
    await vi.waitFor(() => expect(recorded(email, 'refused')).toEqual(['refused pack: space', expect.stringMatching(/^refused pack: \w+$/)]));
    expect(await outcome(bridge, 'setSetting', { key: 'conflictWinner', value: 'dm' })).toBe('accepted');
    expect(await bridge.removePack('table')).toBeNull();
    expect(statSync(db).size).toBeLessThan(before + MB);
    expect((await running.file(dm, 'pack', packOf('1.2.0', 8 * MB))).status).toBe(200);
  });

  it('far past its space lets a pack be taken out and nothing else be written', async () => {
    const email = 'past@example.com';
    const device: Device = { pack: packOf('1.0.0') };
    const { dm, bridge } = await openTable(email, device);
    const picked = await bridge.pickPack();
    await bridge.addPack(picked?.problem === null ? picked.id : '');
    const filler = join(folderOf(dm), 'filler');
    writeFileSync(filler, '');
    truncateSync(filler, PLAY_ROOM + 20 * MB);
    give(email, { space: 10 * MB });
    await vi.waitFor(async () => expect(await readOnly(bridge)).toBe('space'));
    expect(await outcome(bridge, 'setSetting', { key: 'conflictWinner', value: 'dm' })).toBe('readOnly');
    expect(await bridge.removePack('table')).toBeNull();
    truncateSync(filler, 0);
    await vi.waitFor(async () => expect(await readOnly(bridge)).toBeNull());
  });

  it('keeps the last three campaigns replaced by a restore', async () => {
    const device: Device = {};
    const { dm, bridge } = await openTable('restores@example.com', device);
    await bridge.backupNow();
    for (const day of ['01', '02', '03', '04']) writeFileSync(join(folderOf(dm), `before-restore_2026-01-${day}T000000.twentide-backup`), '');
    writeFileSync(join(folderOf(dm), 'before-update_x_format-1.twentide-backup'), '');
    const picked = await bridge.pickBackup();
    await bridge.restoreBackup(picked?.id ?? '');
    const kept = readdirSync(folderOf(dm)).filter((n) => n.startsWith('before-')).toSorted();
    expect(kept).toEqual(['before-restore_2026-01-03T000000.twentide-backup', 'before-restore_2026-01-04T000000.twentide-backup', expect.stringMatching(/^before-restore_202[6-9]-/), 'before-update_x_format-1.twentide-backup']);
    expect(existsSync(join(folderOf(dm), 'campaign.db'))).toBe(true);
    await vi.waitFor(() => expect(recorded('restores@example.com', 'dropReplaced')).toEqual(['dropReplaced files=2']));
  });
});
