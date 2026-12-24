// Backups of a campaign: a copy of the whole database, keys sealed as they are. Restored where they open, it is the
// same table; anywhere else the campaign gets new keys and is a new table for the phones.
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MAX_NAME, STATE_SCHEMA_VERSION, type Fact, type Json, type Storage } from '@twentide/core';
import { openKeys, readCampaign, renewCampaign, type CampaignRecord, type KeyMaking } from './campaign.ts';
import { forgetSecret } from './join-secret.ts';
import type { KeySealer } from './sealer.ts';
import { ownSchema, SCHEMA_VERSION, schemaOf, SqliteStorage } from './storage.ts';

export const BACKUP_SUFFIX = '.twentide-backup';
/** Automatic backups kept per campaign in their folder; older ones are deleted. */
export const BACKUPS_KEPT = 20;

export interface BackupInfo {
  readonly campaignId: string
  readonly name: string
  /** When the last fact in it was recorded, as ISO 8601; null for a campaign with none. */
  readonly lastChange: string | null
  /** Whether this program opens its keys: false for a backup of another PC or another user. */
  readonly keysOpen: boolean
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
    // Anything but our own tables was put there by someone else, and might run by itself.
    const own = ownSchema();
    if (schemaOf(database).some((sql) => !own.has(sql))) throw new BackupError('not a campaign backup');
    const kept = database.prepare("SELECT value FROM kv WHERE key = 'campaign'").get() as { value: string } | undefined;
    if (!kept) throw new BackupError('there is no campaign in this file');
    const record = JSON.parse(kept.value) as CampaignRecord;
    // Whoever lists campaigns shows it, outside the campaign.
    if (typeof record.name !== 'string' || record.name.trim() === '' || record.name.length > MAX_NAME) throw new BackupError('the campaign in this file has no valid name');
    const keysOpen = await openKeys(record, sealer).then(() => true, () => false);
    const last = database.prepare('SELECT body FROM facts ORDER BY id DESC LIMIT 1').get() as { body: string } | undefined;
    const fact = last ? (JSON.parse(last.body) as Pick<Fact, 'time' | 'sv'>) : null;
    if (fact && fact.sv > STATE_SCHEMA_VERSION) throw new BackupError('written by a newer program');
    const time = fact?.time ?? null;
    return { campaignId: record.id, name: record.name, lastChange: time === null ? null : new Date(time).toISOString(), keysOpen };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(`the file cannot be opened: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    database?.close();
  }
}

const JOURNALS = ['-wal', '-shm'];

const discard = (path: string, suffixes: readonly string[]): void => {
  for (const suffix of suffixes) rmSync(`${path}${suffix}`, { force: true });
};

/**
 * Copies the backup beside `databasePath` and, given `making`, makes the copy a new table with new keys. Nothing is
 * replaced until the function it returns is called: the database there must be closed by then; its journal is discarded.
 * `entries` are written in the copy, by key.
 */
export async function prepareRestore(backupPath: string, databasePath: string, making: KeyMaking | null, entries: Readonly<Record<string, Json>> = {}): Promise<() => void> {
  const partial = `${databasePath}.restoring`;
  discard(partial, ['', ...JOURNALS]);
  copyFileSync(backupPath, partial);
  const storage = new SqliteStorage(partial);
  try {
    if (making) await renewCampaign(storage, making);
    // An invitation replaced since the backup does not come back with it.
    await forgetSecret(storage);
    storage.putAll(entries);
  } catch (error) {
    storage.close();
    discard(partial, ['', ...JOURNALS]);
    throw new BackupError(`the campaign in this file cannot be read: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  storage.close();
  return () => {
    discard(databasePath, JOURNALS);
    renameSync(partial, databasePath);
  };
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

/** What a restore replaced: the campaign, or a database that could not be read. By their time, which is in the name. */
const REPLACED = [new RegExp(`^before-restore_.+\\${BACKUP_SUFFIX}$`), /^damaged_.+\.db$/];

/** Deletes from `folder` what restores replaced, but the last `kept` of each kind. */
export function rotateReplaced(folder: string, kept: number): number {
  const names = readdirSync(folder).toSorted();
  const old = REPLACED.flatMap((kind) => names.filter((n) => kind.test(n)).slice(0, -kept));
  for (const name of old) rmSync(join(folder, name), { force: true });
  return old.length;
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
