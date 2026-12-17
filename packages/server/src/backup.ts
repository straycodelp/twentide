// Backups of a campaign: a copy of the whole database, keys sealed as they are. Restored where they open, it is the
// same table; anywhere else the campaign gets new keys and is a new table for the phones.
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { STATE_SCHEMA_VERSION, type Fact, type Storage } from '@twentide/core';
import { openKeys, readCampaign, type CampaignRecord } from './campaign.ts';
import type { KeySealer } from './sealer.ts';
import { SCHEMA_VERSION, SqliteStorage } from './storage.ts';

export const BACKUP_SUFFIX = '.twentide-backup';
/** Automatic backups kept per campaign in their folder; older ones are deleted. */
export const BACKUPS_KEPT = 20;

export interface BackupInfo {
  readonly campaignId: string
  readonly name: string
  /** When the last fact in it was recorded, as ISO 8601; null for a campaign with none. */
  readonly lastChange: string | null
}

export class BackupError extends Error {
  override readonly name = 'BackupError';
}

const stamp = (now: Date): string => now.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '');

export function backupName(record: CampaignRecord, now: Date): string {
  const slug = record.name.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'campaign';
  return `${slug}_${stamp(now)}_${record.id}${BACKUP_SUFFIX}`;
}

/** Writes beside `path` and renames, so a backup on disk is always whole. An existing file is replaced. */
export function writeBackup(storage: SqliteStorage, path: string): void {
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  storage.copyTo(partial);
  renameSync(partial, path);
}

/** How the campaign's saved format compares with the one this program writes. */
export async function savedFormat(storage: Storage): Promise<'current' | 'older' | 'newer'> {
  const last = await storage.lastFact();
  if (!last || last.sv === STATE_SCHEMA_VERSION) return 'current';
  return last.sv < STATE_SCHEMA_VERSION ? 'older' : 'newer';
}

/**
 * Before a campaign of an older format is first opened, a copy as that program left it, in `folder`. Null when there is
 * nothing to convert. Its name is not one `rotateBackups` deletes. One file per format: until a fact of the new one is
 * written, the copy is the same.
 */
export async function backupBeforeUpdate(storage: SqliteStorage, folder: string): Promise<string | null> {
  const last = await storage.lastFact();
  const record = await readCampaign(storage);
  if (!last || !record || (await savedFormat(storage)) !== 'older') return null;
  const path = join(folder, `before-update_${record.id}_format-${last.sv}${BACKUP_SUFFIX}`);
  writeBackup(storage, path);
  return path;
}

/** Checks that `path` is a whole database of a campaign this program can open. Changes nothing. */
export async function inspectBackup(path: string, sealer: KeySealer): Promise<BackupInfo> {
  if (!existsSync(path)) throw new BackupError('the file does not exist');
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(path, { readOnly: true });
    const check = database.prepare('PRAGMA integrity_check').get() as { integrity_check?: unknown };
    const version = Number((database.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
    if (check.integrity_check !== 'ok') throw new BackupError('the file is damaged');
    if (version < 1 || version > SCHEMA_VERSION) throw new BackupError('not a campaign backup, or written by a newer program');
    const kept = database.prepare("SELECT value FROM kv WHERE key = 'campaign'").get() as { value: string } | undefined;
    if (!kept) throw new BackupError('there is no campaign in this file');
    const record = JSON.parse(kept.value) as CampaignRecord;
    await openKeys(record, sealer);
    const last = database.prepare('SELECT body FROM facts ORDER BY id DESC LIMIT 1').get() as { body: string } | undefined;
    const fact = last ? (JSON.parse(last.body) as Pick<Fact, 'time' | 'sv'>) : null;
    if (fact && fact.sv > STATE_SCHEMA_VERSION) throw new BackupError('written by a newer program');
    const time = fact?.time ?? null;
    return { campaignId: record.id, name: record.name, lastChange: time === null ? null : new Date(time).toISOString() };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(`the file cannot be opened: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    database?.close();
  }
}

/** Puts a copy of the backup at `databasePath`. The database there must be closed; its journal is discarded. */
export function restoreBackup(backupPath: string, databasePath: string): void {
  const partial = `${databasePath}.restoring`;
  copyFileSync(backupPath, partial);
  for (const suffix of ['-wal', '-shm']) rmSync(`${databasePath}${suffix}`, { force: true });
  renameSync(partial, databasePath);
}

/** Deletes the oldest automatic backups of a campaign beyond `keep`; touches no other file. */
export function rotateBackups(folder: string, campaignId: string, keep = BACKUPS_KEPT): void {
  const ending = `_${campaignId}${BACKUP_SUFFIX}`;
  const own = readdirSync(folder)
    .filter((name) => name.endsWith(ending))
    // The stamp sorts by time; the name before it may change with the campaign's.
    .toSorted((a, b) => a.slice(-ending.length - 17, -ending.length).localeCompare(b.slice(-ending.length - 17, -ending.length)));
  for (const name of own.slice(0, Math.max(0, own.length - keep))) rmSync(join(folder, name), { force: true });
}

/** Whether two existing paths are on one volume, so one disk failing loses both. */
export const sameVolume = (a: string, b: string): boolean => statSync(a).dev === statSync(b).dev;

/** Backs the campaign up to a folder, once per change. */
export class AutoBackup {
  #written: string | null = null;

  /** Whether something changed and a backup was written. */
  async run(storage: SqliteStorage, folder: string, now: Date): Promise<boolean> {
    const record = await readCampaign(storage);
    const last = await storage.lastFact();
    if (!record || !last) return false;
    const mark = `${folder}|${record.id}|${last.epoch}:${last.seq}`;
    if (mark === this.#written) return false;
    writeBackup(storage, join(folder, backupName(record, now)));
    rotateBackups(folder, record.id);
    this.#written = mark;
    return true;
  }
}
