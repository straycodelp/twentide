// One process at a time on some data. The lock is the operating system's, on a file SQLite holds: a process that dies
// lets it go, however it dies.
import { DatabaseSync } from 'node:sqlite';

export interface Lock {
  release(): void
}

/** Takes the lock at `path`, waiting at most `waitMs` for who has it. Throws when it stays taken. */
export function takeLock(path: string, waitMs: number): Lock {
  const database = new DatabaseSync(path, { timeout: waitMs });
  try {
    database.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    database.close();
    throw new Error(`another process is using ${path}`, { cause: error });
  }
  return { release: () => database.close() };
}
