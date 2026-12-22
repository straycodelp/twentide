// Automatic backups of the open campaign: the folder they go to and when they run.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AutoBackup, sameVolume } from './backup.ts';
import type { BackupStatus } from './bridge.ts';
import type { SqliteStorage } from './storage.ts';

/** How often something new to back up is looked for; also run when the program stops. */
const AUTO_BACKUP_MS = 10 * 60_000;

/** Kept outside the campaign database, which a restore replaces. */
interface Settings {
  readonly backupFolder?: string
}

export class BackupFolder {
  readonly #settingsPath: string;
  readonly #dataDir: string;
  readonly #storage: () => SqliteStorage | null;
  readonly #changed: () => void;
  readonly #auto = new AutoBackup();
  #folder: string | null;
  #last: string | null = null;
  #failed = false;
  #timer: ReturnType<typeof setInterval> | null = null;
  #running: Promise<void> = Promise.resolve();

  /** `dataDir` holds the database; `storage` gives the open one, or null when there is none. */
  constructor(dataDir: string, storage: () => SqliteStorage | null, changed: () => void) {
    this.#dataDir = dataDir;
    this.#settingsPath = join(dataDir, 'settings.json');
    this.#storage = storage;
    this.#changed = changed;
    this.#folder = readSettings(this.#settingsPath).backupFolder ?? null;
  }

  get status(): BackupStatus {
    const folder = this.#folder;
    const reachable = folder !== null && existsSync(folder);
    return {
      folder,
      onSameDisk: reachable && sameVolume(folder, this.#dataDir),
      last: this.#last,
      failed: this.#failed || (folder !== null && !reachable),
    };
  }

  start(): void {
    this.#timer ??= setInterval(() => void this.run(), AUTO_BACKUP_MS);
    void this.run();
  }

  stop(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
  }

  setFolder(folder: string): Promise<void> {
    this.#folder = folder;
    const settings: Settings = { ...readSettings(this.#settingsPath), backupFolder: folder };
    writeFileSync(this.#settingsPath, JSON.stringify(settings, null, 2));
    return this.run();
  }

  /** One run at a time; a failure shows on the screen and is tried again next time. */
  run(): Promise<void> {
    this.#running = this.#running.then(async () => {
      const storage = this.#storage();
      if (!storage || !this.#folder) return;
      try {
        const now = new Date();
        if (await this.#auto.run(storage, this.#folder, now)) this.#last = now.toISOString();
        this.#failed = false;
      } catch (error) {
        console.error(error);
        this.#failed = true;
      }
      this.#changed();
    });
    return this.#running;
  }
}

function readSettings(path: string): Settings {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { backupFolder?: unknown };
    return typeof parsed.backupFolder === 'string' ? { backupFolder: parsed.backupFolder } : {};
  } catch {
    return {};
  }
}
