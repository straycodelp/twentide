import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  AutoBackup,
  backupName,
  BackupError,
  createCampaign,
  inspectBackup,
  readCampaign,
  restoreBackup,
  rotateBackups,
  sameVolume,
  SqliteStorage,
  systemRandom,
  unsealed,
  writeBackup,
  type KeySealer,
} from '../src/index.ts';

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
    restoreBackup(backup, path);
    const restored = new SqliteStorage(path);
    expect((await restored.readFacts(null)).map((f) => f.seq)).toEqual([1]);
    expect((await readCampaign(restored))?.name).toBe('Restore me');
    restored.close();
  });

  it('restores over a database that was lost or damaged', async () => {
    const { path, storage } = await campaign('Lost');
    const backup = join(dir, 'lost.twentide-backup');
    writeBackup(storage, backup);
    storage.close();
    writeFileSync(path, 'not a database');
    restoreBackup(backup, path);
    const restored = new SqliteStorage(path);
    expect((await readCampaign(restored))?.name).toBe('Lost');
    restored.close();
  });

  it('refuses a file that is not a backup', async () => {
    const junk = join(dir, 'junk.twentide-backup');
    writeFileSync(junk, 'hello');
    await expect(inspectBackup(junk, unsealed)).rejects.toThrow(BackupError);
    await expect(inspectBackup(join(dir, 'missing'), unsealed)).rejects.toThrow(BackupError);
    const { storage } = await campaign('Foreign keys');
    const backup = join(dir, 'foreign.twentide-backup');
    writeBackup(storage, backup);
    storage.close();
    const other: KeySealer = { kind: 'other', seal: async (b) => b, open: async (b) => b };
    await expect(inspectBackup(backup, other)).rejects.toThrow('sealed by "none"');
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
