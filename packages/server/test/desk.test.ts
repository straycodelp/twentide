// What the DM's screens ask of a campaign, with no window: the desk over SQLite on disk.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { Desk, readPackFiles, unsealed, type DeskOptions } from '../src/index.ts';

const packs = readPackFiles([fileURLToPath(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url))]);
const root = mkdtempSync(join(tmpdir(), 'twentide-desk-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Fixture {
  readonly desk: Desk
  readonly dir: string
  readonly awake: () => number
}

/** A desk whose files are chosen by the test; `picks` is read at each call. */
async function start(name: string, picks: { save?: string, open?: string | null, folder?: string } = {}, dir = join(root, name)): Promise<Fixture> {
  mkdirSync(dir, { recursive: true });
  let awake = 0;
  const options: DeskOptions = {
    dir,
    sealer: unsealed,
    packs,
    code: 'test',
    appDir: null,
    port: 0,
    files: {
      pickPack: async () => picks.open ?? null,
      pickBackup: async () => picks.open ?? null,
      saveBackup: async () => picks.save ?? null,
      pickBackupFolder: async () => picks.folder ?? null,
    },
    network: { warns: false, check: async () => false, trust: () => {} },
    keepAwake: () => {
      awake++;
      return () => void awake--;
    },
    changed: () => {},
  };
  const desk = new Desk(options);
  await desk.start();
  return { desk, dir, awake: () => awake };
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
    const { desk } = await start('refusals');
    await expect(desk.create({ name: '', dmName: 'Sam' })).rejects.toThrow('the campaign name');
    await expect(desk.submit('setPacks', {})).rejects.toThrow('no campaign is open');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    await expect(desk.submit('setPacks', {})).rejects.toThrow('campaign settings');
    await expect(desk.submit('rename', [])).rejects.toThrow('type and its arguments');
    await expect(desk.listenOn('203.0.113.1')).rejects.toThrow('not an address');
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

  it('says a database it cannot read is damaged', async () => {
    const dir = join(root, 'damaged');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'campaign.db'), 'not a database, though long enough to be taken for a broken one');
    const { desk } = await start('damaged');
    expect(desk.snapshot().phase).toBe('damaged');
    await desk.stop();
  });
});
