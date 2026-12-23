// The backup of a whole service, for whoever runs it: every campaign, the accounts and the service keys, in one
// encrypted stream. It is a tar for `age`: with the private key it also opens without this program. Made beside a
// running service.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { DatabaseSync } from 'node:sqlite';
import { Decrypter, Encrypter, generateIdentity, identityToRecipient } from 'age-encryption';
import { createTarPacker, type TarPackController } from 'modern-tar';
import { unpackTar } from 'modern-tar/fs';
import { BACKUP_SUFFIX } from '../backup.ts';
import { ServiceDatabase } from './database.ts';
import { parseServiceKeys } from './keys.ts';
import { takeLock } from './lock.ts';
import { CAMPAIGNS_DIR, DATABASE_FILE } from './service.ts';

const KEYS_FILE = 'service.keys';
/** Written last: an archive without it was cut. */
const ABOUT_FILE = 'backup.json';
const CAMPAIGN_FILE = 'campaign.db';
const FORMAT = 1;
const JOURNAL = '-wal';
/** Where copies are made, in the service's data: the only place sure to have the room. */
const COPIES_DIR = 'backup';
const RESTORING_DIR = 'restoring';

/** What stays beside a campaign's database: campaigns replaced by a restore, and those of before an update. */
const isKept = (name: string): boolean => name.endsWith(BACKUP_SUFFIX) || /^damaged_.+\.db$/.test(name);
/** What an archive may hold: whoever has the public key can make one. */
const EXPECTED = /^(?:service\.keys|service\.db|backup\.json|campaigns\/[0-9a-f]{32}\/[^/\\]+)$/;

/** What keeps a backup from being made or restored, in words for whoever runs the service. */
export class BackupProblem extends Error {
  override readonly name = 'BackupProblem';
}

interface About {
  readonly format: number
  readonly made: string
  readonly code: string
  readonly campaigns: number
  /** The campaigns copied as they were found, because their database cannot be read. */
  readonly damaged: readonly string[]
}

/** A new pair: the public key encrypts, and stays with the service; the private one opens, and is kept away from it. */
export async function makeBackupKey(): Promise<{ readonly publicKey: string, readonly privateKey: string }> {
  const privateKey = await generateIdentity();
  return { publicKey: await identityToRecipient(privateKey), privateKey };
}

/** A consistent copy, whoever is writing. Read-only: closing it must not touch the journal of a database replaced meanwhile. */
function copyDatabase(from: string, to: string): void {
  const db = new DatabaseSync(from, { readOnly: true, timeout: 10_000 });
  try {
    db.prepare('VACUUM INTO ?').run(to);
  } finally {
    db.close();
  }
}

async function addFile(tar: TarPackController, name: string, path: string): Promise<void> {
  const file = await open(path);
  try {
    const { size, mtime } = await file.stat();
    const entry = tar.add({ name, size, mtime, mode: 0o600, type: 'file' });
    if (size === 0) return void (await entry.close());
    await pipeline(file.createReadStream({ end: size - 1, autoClose: false }), Writable.fromWeb(entry));
  } finally {
    await file.close();
  }
}

async function addText(tar: TarPackController, name: string, text: string): Promise<void> {
  const bytes = new TextEncoder().encode(text);
  const writer = tar.add({ name, size: bytes.length, mode: 0o600, type: 'file' }).getWriter();
  await writer.write(bytes);
  await writer.close();
}

function canCopy(slug: string, from: string, to: string): boolean {
  try {
    copyDatabase(from, to);
    return true;
  } catch (error) {
    console.error(`campaign ${slug}: its database was not read, and is copied as it is:`, error);
    return false;
  }
}

/** One campaign. False when its database cannot be read: it is then added as it is on the disk, for whoever repairs it. */
async function addCampaign(tar: TarPackController, dir: string, slug: string, copy: string): Promise<boolean> {
  const folder = join(dir, CAMPAIGNS_DIR, slug);
  const into = `${CAMPAIGNS_DIR}/${slug}`;
  const path = join(folder, CAMPAIGN_FILE);
  const whole = canCopy(slug, path, copy);
  try {
    if (whole) await addFile(tar, `${into}/${CAMPAIGN_FILE}`, copy);
    else for (const end of ['', JOURNAL]) if (existsSync(`${path}${end}`)) await addFile(tar, `${into}/${CAMPAIGN_FILE}${end}`, `${path}${end}`);
  } finally {
    rmSync(copy, { force: true });
  }
  if (!existsSync(folder)) return false;
  for (const name of readdirSync(folder).filter(isKept)) {
    try {
      await addFile(tar, `${into}/${name}`, join(folder, name));
    } catch (error) {
      // Deleted since it was listed, because newer ones took its place.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return whole;
}

export interface BackupOptions {
  /** The folder of the service's data. */
  readonly dir: string
  /** The text of the file of the service keys. */
  readonly keys: string
  /** The public key to encrypt to. */
  readonly to: string
  readonly code: string
}

/** Writes the backup to `out`. Returns what is in it; a failure leaves an archive that does not open. */
export async function writeServiceBackup({ dir, keys, to, code }: BackupOptions, out: Writable): Promise<{ readonly campaigns: number, readonly damaged: readonly string[] }> {
  if (!existsSync(join(dir, DATABASE_FILE))) throw new BackupProblem(`there is no service in ${dir}`);
  const encrypter = new Encrypter();
  encrypter.addRecipient(to);
  const lock = takeLock(join(dir, 'backup.lock.db'), 0);
  const copies = join(dir, COPIES_DIR);
  try {
    rmSync(copies, { recursive: true, force: true });
    mkdirSync(copies, { mode: 0o700 });
    const { readable, controller } = createTarPacker();
    const pack = async (): Promise<{ campaigns: number, damaged: string[] }> => {
      // First the list of the campaigns, then each: one made meanwhile is in the next backup, whole.
      const copy = join(copies, DATABASE_FILE);
      copyDatabase(join(dir, DATABASE_FILE), copy);
      const slugs = readCopy(copy, keys);
      await addText(controller, KEYS_FILE, keys);
      await addFile(controller, DATABASE_FILE, copy);
      const damaged: string[] = [];
      for (const slug of slugs) if (!(await addCampaign(controller, dir, slug, join(copies, CAMPAIGN_FILE)))) damaged.push(slug);
      const about: About = { format: FORMAT, made: new Date().toISOString(), code, campaigns: slugs.length, damaged };
      await addText(controller, ABOUT_FILE, JSON.stringify(about));
      controller.finalize();
      return { campaigns: slugs.length, damaged };
    };
    const packed = pack().catch((error: unknown) => {
      controller.error(error);
      throw error;
    });
    const sent = encrypter.encrypt(readable).then((encrypted) => pipeline(Readable.fromWeb(encrypted as ReadableStream), out, { end: false }));
    const [result] = await Promise.all([packed, sent]);
    return result;
  } finally {
    rmSync(copies, { recursive: true, force: true });
    lock.release();
  }
}

/** The campaigns in a copy of the service database. Throws when `keys` are not those that open them. */
function readCopy(path: string, keys: string): string[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const used = db.prepare('SELECT id FROM service_key').get()?.['id'];
    if (used !== undefined && !parseServiceKeys(keys).some((k) => k.id === used)) throw new BackupProblem(`the service key ${String(used)}, in use, is not in the file of the keys`);
    return db.prepare('SELECT slug FROM campaigns ORDER BY slug').all().map((c) => String(c['slug']));
  } finally {
    db.close();
  }
}

export interface RestoreOptions {
  /** Where the service's data go: a folder with nothing in it, or none. */
  readonly dir: string
  /** Where the service keys go, unless they are there already. */
  readonly keyFile: string
  /** The private key. */
  readonly privateKey: string
}

export interface Restored {
  readonly made: string
  readonly campaigns: number
  /** The campaigns whose database cannot be read. */
  readonly damaged: readonly string[]
}

/**
 * Puts the service of a backup in an empty place. The devices of players and DMs go on as they were; every session is
 * over, since one closed after the backup would be open again.
 */
export async function restoreService({ dir, keyFile, privateKey }: RestoreOptions, archive: Readable): Promise<Restored> {
  if (existsSync(dir) && readdirSync(dir).some((name) => name !== RESTORING_DIR && name !== 'lost+found')) throw new BackupProblem(`${dir} is not empty: a backup is restored where there is nothing`);
  const place = join(dir, RESTORING_DIR);
  rmSync(place, { recursive: true, force: true });
  mkdirSync(place, { recursive: true, mode: 0o700 });
  try {
    await unpack(privateKey, archive, place);
    const about = readAbout(place);
    const keys = readFileSync(join(place, KEYS_FILE), 'utf8');
    readCopy(join(place, DATABASE_FILE), keys);
    const damaged = openAll(place);
    placeKeys(keyFile, keys, join(place, DATABASE_FILE));
    mkdirSync(join(place, CAMPAIGNS_DIR), { recursive: true });
    // The service database last: without it there is no service here.
    for (const name of [CAMPAIGNS_DIR, DATABASE_FILE]) renameSync(join(place, name), join(dir, name));
    return { made: about.made, campaigns: about.campaigns, damaged };
  } finally {
    rmSync(place, { recursive: true, force: true });
  }
}

async function unpack(privateKey: string, archive: Readable, place: string): Promise<void> {
  const decrypter = new Decrypter();
  try {
    decrypter.addIdentity(privateKey.trim());
  } catch (error) {
    throw new BackupProblem('this is not a private key such as AGE-SECRET-KEY-1...', { cause: error });
  }
  try {
    const plain = await decrypter.decrypt(Readable.toWeb(archive) as globalThis.ReadableStream<Uint8Array>);
    const files = unpackTar(place, {
      fmode: 0o600,
      dmode: 0o700,
      filter: ({ name, type }) => {
        if (type !== 'file' || !EXPECTED.test(name)) throw new BackupProblem(`"${name}" does not belong in a backup`);
        return true;
      },
    });
    await pipeline(Readable.fromWeb(plain as ReadableStream), files);
  } catch (error) {
    if (error instanceof BackupProblem) throw error;
    throw new BackupProblem(`the backup does not open: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function readAbout(place: string): About {
  const path = join(place, ABOUT_FILE);
  if (!existsSync(path)) throw new BackupProblem('the backup is not whole');
  const about = JSON.parse(readFileSync(path, 'utf8')) as About;
  if (about.format !== FORMAT) throw new BackupProblem(`the backup was made by another version of the program (format ${about.format})`);
  return about;
}

/** Checks each campaign, and ends the sessions. Returns the campaigns that cannot be read. */
function openAll(place: string): string[] {
  const service = new ServiceDatabase(join(place, DATABASE_FILE));
  try {
    service.accounts.closeAll();
    service.accounts.record({ action: 'restoreService', account: null, session: null, client: null });
    return service.slugs().filter((slug) => !isWhole(join(place, CAMPAIGNS_DIR, slug, CAMPAIGN_FILE)));
  } finally {
    service.close();
  }
}

function isWhole(path: string): boolean {
  if (!existsSync(path)) return false;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    return db.prepare('PRAGMA quick_check').get()?.['quick_check'] === 'ok';
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** Writes the keys where there are none; those found there must open this service. */
function placeKeys(keyFile: string, keys: string, database: string): void {
  if (existsSync(keyFile) && statSync(keyFile).size > 0) return void readCopy(database, readFileSync(keyFile, 'utf8'));
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, keys, { mode: 0o600 });
}
