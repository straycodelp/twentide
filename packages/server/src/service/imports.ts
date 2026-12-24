// The backups an account sent to make a campaign from: checked before there is one, and kept until the DM confirms.
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { BackupError } from '../backup.ts';
import type { PickedCampaign } from '../bridge.ts';
import { checkBackupApart, type CheckLimits } from './check-file.ts';
import { campaignKeys, type ServiceKey } from './keys.ts';
import { withoutPaths } from './without-paths.ts';

/** How long one waits for its DM to confirm. */
const KEPT_MS = 10 * 60_000;
const ID_BYTES = 16;

export interface ImportOptions {
  /** Emptied at the start: nothing sent outlives the service. */
  readonly folder: string
  /** The program that checks a file, that of the campaigns. */
  readonly worker: string
  readonly keys: readonly ServiceKey[]
  readonly packs: readonly string[]
  readonly code: string
  readonly limits: CheckLimits
}

interface Kept {
  readonly id: string
  readonly path: string
  readonly name: string
  /** A campaign is being made from it. */
  using: boolean
  timer: ReturnType<typeof setTimeout> | undefined
}

/** The backup is not there: never sent, waited for too long, or replaced by another. */
export class NoSuchImport extends Error {
  override readonly name = 'NoSuchImport';
}

export class Imports {
  readonly #options: ImportOptions;
  /** One for each account. */
  readonly #kept = new Map<string, Kept>();

  constructor(options: ImportOptions) {
    this.#options = options;
    rmSync(options.folder, { recursive: true, force: true });
  }

  /** Takes the backup in `request` and checks it. It replaces the one the account sent before. */
  async take(account: string, request: IncomingMessage, signal: AbortSignal): Promise<PickedCampaign> {
    const { folder, worker, keys, packs, code, limits } = this.#options;
    const id = randomBytes(ID_BYTES).toString('hex');
    const path = join(folder, id, 'file');
    mkdirSync(dirname(path), { recursive: true });
    try {
      await pipeline(request, createWriteStream(path), { signal });
      // The keys of a campaign that does not exist: whatever the backup is of, it becomes a new table.
      const { name, lastChange } = await checkBackupApart({ path, keys: campaignKeys(keys, id), packs, code }, limits, signal, worker);
      const kept: Kept = { id, path, name, using: false, timer: undefined };
      this.forget(account);
      this.#kept.set(account, kept);
      this.#wait(account, kept);
      return { id, name, lastChange };
    } catch (error) {
      discard(path);
      throw error instanceof BackupError ? new BackupError(withoutPaths(error.message, folder)) : error;
    }
  }

  /** Makes something of the backup `id` of `account`, which then goes; it stays when `make` fails. */
  async use<T>(account: string, id: string, make: (backup: { readonly path: string, readonly name: string }) => Promise<T>): Promise<T> {
    const kept = this.#kept.get(account);
    if (kept?.id !== id || kept.using) throw new NoSuchImport('no such backup');
    kept.using = true;
    clearTimeout(kept.timer);
    let made = false;
    try {
      const result = await make(kept);
      made = true;
      return result;
    } finally {
      kept.using = false;
      if (this.#kept.get(account) !== kept) discard(kept.path);
      // The campaign takes the file away once it is restored, also when what comes after fails.
      else if (made || !existsSync(kept.path)) this.forget(account);
      else this.#wait(account, kept);
    }
  }

  stop(): void {
    for (const { timer } of this.#kept.values()) clearTimeout(timer);
    this.#kept.clear();
    rmSync(this.#options.folder, { recursive: true, force: true });
  }

  #wait(account: string, kept: Kept): void {
    kept.timer = setTimeout(() => this.forget(account), KEPT_MS);
    kept.timer.unref();
  }

  /** Takes away the backup the account sent, if one waits. */
  forget(account: string): void {
    const kept = this.#kept.get(account);
    if (!kept) return;
    clearTimeout(kept.timer);
    this.#kept.delete(account);
    // One in use goes when that is over.
    if (!kept.using) discard(kept.path);
  }
}

const discard = (path: string): void => rmSync(dirname(path), { recursive: true, force: true });
