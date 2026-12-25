import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { STATE_SCHEMA_VERSION, type Json } from '@twentide/core';
import {
  AutoBackup,
  backupBeforeUpdate,
  backupName,
  BackupError,
  createCampaign,
  inspectBackup,
  prepareRestore,
  readCampaign,
  rotateBackups,
  sameVolume,
  savedFormat,
  SqliteStorage,
  systemRandom,
  unsealed,
  writeBackup,
} from '../src/index.ts';
import { factsOf } from '../../core/test/facts.ts';

const dir = mkdtempSync(join(tmpdir(), 'twentide-backup-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const at = (second: number): Date => new Date(Date.UTC(2026, 11, 16, 20, 0, second));

const fact = (seq: number) =>
  ({ epoch: 'E1', seq, prev: 'p', sv: 1, time: 1_000 * seq, kind: 'system', system: { type: 'clamp' }, status: 'accepted', effects: [], sig: 's' }) as const;

async function campaign(name: string): Promise<{ readonly path: string, readonly storage: SqliteStorage }> {
  const path = join(dir, `${name}.db`);
  const storage = new SqliteStorage(path);
  await createCampaign(storage, { name, random: systemRandom, now: new Date(), sealer: unsealed });
  await storage.append(fact(1));
  return { path, storage };
}

describe('backups', () => {
  it('a restored backup holds what was there when it was taken, and nothing later', async () => {
    const { path, storage } = await campaign('Restore me');
    const backup = join(dir, 'one.twentide-backup');
    writeBackup(storage, backup);
    await storage.append(fact(2));
    storage.close();

    expect(await inspectBackup(backup, unsealed)).toMatchObject({ name: 'Restore me', lastChange: new Date(1_000).toISOString() });
    (await prepareRestore(backup, path, null))();
    const restored = new SqliteStorage(path);
    expect((await factsOf(restored)).map((f) => f.seq)).toEqual([1]);
    expect((await readCampaign(restored))?.name).toBe('Restore me');
    restored.close();
  });

  it('restores over a database that was lost or damaged', async () => {
    const { path, storage } = await campaign('Lost');
    const backup = join(dir, 'lost.twentide-backup');
    writeBackup(storage, backup);
    storage.close();
    writeFileSync(path, 'not a database');
    (await prepareRestore(backup, path, null))();
    const restored = new SqliteStorage(path);
    expect((await readCampaign(restored))?.name).toBe('Lost');
    restored.close();
  });

  it('refuses a file that is not a backup', async () => {
    const junk = join(dir, 'junk.twentide-backup');
    writeFileSync(junk, 'hello');
    await expect(inspectBackup(junk, unsealed)).rejects.toThrow(BackupError);
    await expect(inspectBackup(join(dir, 'missing'), unsealed)).rejects.toThrow(BackupError);
  });

  it.each([['too long', 'N'.repeat(101)], ['empty', ' '], ['not a text', { a: 1 }]])('refuses a campaign whose name is %s', async (_what, name) => {
    const { storage } = await campaign(`Name ${_what}`);
    const record = await readCampaign(storage);
    await storage.put('campaign', { ...record, name } as unknown as Json);
    const backup = join(dir, 'name.twentide-backup');
    writeBackup(storage, backup);
    storage.close();
    await expect(inspectBackup(backup, unsealed)).rejects.toThrow(BackupError);
  });

  it('writes automatic backups only when something changed, and keeps the newest', async () => {
    const folder = join(dir, 'auto');
    mkdirSync(folder);
    writeFileSync(join(folder, 'notes.txt'), 'not ours');
    const { storage } = await campaign('Auto');
    const auto = new AutoBackup();
    expect(await auto.run(storage, folder, at(0))).toBe(true);
    expect(await auto.run(storage, folder, at(1))).toBe(false);
    await storage.append(fact(2));
    expect(await auto.run(storage, folder, at(2))).toBe(true);
    expect(readdirSync(folder).filter((n) => n.endsWith('.twentide-backup'))).toHaveLength(2);

    const record = await readCampaign(storage);
    storage.close();
    rotateBackups(folder, record!.id, 1);
    expect(readdirSync(folder).toSorted()).toEqual([backupName(record!, at(2)), 'notes.txt'].toSorted());
  });

  it('says when a folder is on the same volume as the database', () => {
    expect(sameVolume(dir, dir)).toBe(true);
  });
});

describe('a campaign of another format', () => {
  it('an older one is copied as it was, once per format, and the copy opens', async () => {
    const { storage } = await campaign('Older');
    expect(await savedFormat(storage)).toBe('older');
    const copy = await backupBeforeUpdate(storage, dir);
    expect(await backupBeforeUpdate(storage, dir)).toBe(copy);
    expect(await inspectBackup(copy as string, unsealed)).toMatchObject({ name: 'Older' });

    const record = await readCampaign(storage);
    rotateBackups(dir, record?.id ?? '', 0);
    expect(existsSync(copy as string)).toBe(true);

    await storage.append({ ...fact(2), sv: STATE_SCHEMA_VERSION });
    expect(await savedFormat(storage)).toBe('current');
    expect(await backupBeforeUpdate(storage, dir)).toBeNull();
    storage.close();
  });

  it('a newer one is told apart, and its backup is refused', async () => {
    const { storage } = await campaign('Newer');
    await storage.append({ ...fact(2), sv: STATE_SCHEMA_VERSION + 1 });
    expect(await savedFormat(storage)).toBe('newer');
    expect(await backupBeforeUpdate(storage, dir)).toBeNull();
    const backup = join(dir, 'newer.twentide-backup');
    writeBackup(storage, backup);
    await expect(inspectBackup(backup, unsealed)).rejects.toThrow('newer program');
    storage.close();
  });
});
