// What the DM's screens ask of a campaign, with no window: the desk over SQLite on disk.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { toBase64Url } from '@twentide/core';
import { Desk, Lan, readPackFiles, unsealed, type DeskOptions, type Host, type Reach } from '../src/index.ts';

const packs = readPackFiles([fileURLToPath(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url))]);
const ALICE = toBase64Url(new Uint8Array(32).fill(14));
const root = mkdtempSync(join(tmpdir(), 'twentide-desk-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Fixture {
  readonly desk: Desk
  readonly lan: Lan
  readonly dir: string
  readonly awake: () => number
  /** The secret of the invitation in use. */
  readonly secret: () => string
}

/** A desk whose files are chosen by the test; `picks` is read at each call. */
async function start(name: string, picks: { save?: string, open?: string | null, folder?: string } = {}, dir = join(root, name), lastingInvitation = false): Promise<Fixture> {
  mkdirSync(dir, { recursive: true });
  let awake = 0;
  const reach = new Lan({ appDir: null, port: 0, network: { warns: false, check: async () => false, trust: () => {} } });
  let host: Host | null = null;
  const open = reach.open.bind(reach);
  reach.open = (opened, changed) => {
    host = opened;
    return open(opened, changed);
  };
  const options: DeskOptions = {
    dir,
    sealer: unsealed,
    packs,
    code: 'test',
    files: {
      pickPack: async () => picks.open ?? null,
      pickBackup: async () => picks.open ?? null,
      saveBackup: async () => picks.save ?? null,
      pickBackupFolder: async () => picks.folder ?? null,
    },
    reach,
    lastingInvitation,
    keepAwake: () => {
      awake++;
      return () => void awake--;
    },
    changed: () => {},
  };
  const desk = new Desk(options);
  await desk.start();
  return { desk, lan: reach, dir, awake: () => awake, secret: () => host?.joinPayload().secret ?? '' };
}

describe('the desk', () => {
  it('creates a campaign, keeps it across a restart and lets go when stopped', async () => {
    const first = await start('create');
    expect(first.desk.snapshot().phase).toBe('new');
    expect(first.desk.isOpen).toBe(false);

    await first.desk.create({ name: ' The Keep ', dmName: 'Sam' });
    expect(first.desk.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'The Keep' } });
    expect(first.awake()).toBe(1);
    await expect(first.desk.create({ name: 'Other', dmName: 'Sam' })).rejects.toThrow('already open');
    await first.desk.stop();
    expect(first.awake()).toBe(0);

    const again = await start('create');
    expect(again.desk.snapshot().campaign?.name).toBe('The Keep');
    await again.desk.stop();
  });

  it('refuses what the screens may not ask', async () => {
    const { desk, lan } = await start('refusals');
    await expect(desk.create({ name: '', dmName: 'Sam' })).rejects.toThrow('the campaign name');
    await expect(desk.submit('setPacks', {})).rejects.toThrow('no campaign is open');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    await expect(desk.submit('setPacks', {})).rejects.toThrow('campaign settings');
    await expect(desk.submit('rename', [])).rejects.toThrow('type and its arguments');
    await expect(lan.listenOn('203.0.113.1')).rejects.toThrow('not an address');
    expect(() => desk.refuse(1)).toThrow('device key');
    await desk.stop();
  });

  it('saves a backup where asked and restores it', async () => {
    const file = join(root, 'keep.backup');
    const picks: { save?: string, open?: string } = {};
    const { desk } = await start('backup', picks);
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    await expect(desk.backupNow()).resolves.toBe(false);
    picks.save = file;
    await expect(desk.backupNow()).resolves.toBe(true);

    await expect(desk.restoreBackup()).rejects.toThrow('no backup was picked');
    picks.open = file;
    await expect(desk.pickBackup()).resolves.toMatchObject({ name: 'The Keep', newKeys: false });
    await desk.restoreBackup();
    expect(desk.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'The Keep' } });
    await desk.stop();
  });

  it('keeps a lasting invitation until the DM replaces it, a member is removed or a backup is restored', async () => {
    const file = join(root, 'link.backup');
    const { desk, secret } = await start('link', { save: file, open: file }, undefined, true);
    await expect(desk.newInvitation()).rejects.toThrow('no campaign is open');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const first = secret();
    await desk.backupNow();

    await desk.newInvitation();
    const second = secret();
    expect(second).not.toBe(first);

    await desk.submit('addMember', { person: ALICE, name: 'Alice' });
    await desk.submit('removeMember', { person: ALICE });
    await vi.waitFor(() => expect(secret()).not.toBe(second));
    const third = secret();

    // The invitation replaced since the backup does not come back with it.
    await desk.pickBackup();
    await desk.restoreBackup();
    const fourth = secret();
    expect([first, second, third]).not.toContain(fourth);
    await desk.stop();

    const again = await start('link', {}, undefined, true);
    expect(again.secret()).toBe(fourth);
    await again.desk.stop();
  });

  it('on the local network keeps the QR when a member is removed', async () => {
    const { desk, secret } = await start('qr');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const before = secret();
    await desk.submit('addMember', { person: ALICE, name: 'Alice' });
    await desk.submit('removeMember', { person: ALICE });
    await vi.waitFor(() => expect(desk.snapshot().outbox.every((e) => e.status === 'accepted')).toBe(true));
    expect(secret()).toBe(before);
    await desk.stop();
  });

  it('leaves nothing half open when the devices cannot reach the table, and opens when they can', async () => {
    const dir = join(root, 'unreachable');
    mkdirSync(dir, { recursive: true });
    let taken = true;
    let closed = 0;
    const reach: Reach = {
      open: async () => {
        if (taken) throw new Error('the port is taken');
      },
      close: async () => void closed++,
      joinUrls: ['http://192.168.1.2:8787/'],
      publicNetwork: false,
    };
    const noFiles = { pickPack: async () => null, pickBackup: async () => null, saveBackup: async () => null, pickBackupFolder: async () => null };
    const desk = new Desk({ dir, sealer: unsealed, packs, code: 'test', reach, files: noFiles, keepAwake: () => () => {}, changed: () => {} });
    await desk.start();
    await expect(desk.create({ name: 'The Keep', dmName: 'Sam' })).rejects.toThrow('the port is taken');
    expect([desk.isOpen, closed]).toEqual([false, 1]);
    await desk.stop();

    const again = new Desk({ dir, sealer: unsealed, packs, code: 'test', reach, files: noFiles, keepAwake: () => () => {}, changed: () => {} });
    await again.start();
    expect(again.snapshot()).toMatchObject({ phase: 'failed', failure: { detail: 'the port is taken' } });
    taken = false;
    await again.retry();
    expect(again.snapshot()).toMatchObject({ phase: 'open', joinUrls: ['http://192.168.1.2:8787/'] });
    await again.stop();
  });

  it('says a database it cannot read is damaged', async () => {
    const dir = join(root, 'damaged');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'campaign.db'), 'not a database, though long enough to be taken for a broken one');
    const { desk } = await start('damaged');
    expect(desk.snapshot().phase).toBe('damaged');
    await desk.stop();
  });
});
