// The service's own database: which campaigns there are. What is in a campaign stays in the database of that campaign.
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { NewerDatabaseError } from '../storage.ts';

const SCHEMA_VERSION = 1;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS campaigns (
    slug TEXT PRIMARY KEY,
    created TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS service_key (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    id TEXT NOT NULL
  );
`;

export class ServiceDatabase {
  readonly #db: DatabaseSync;
  readonly #has: StatementSync;
  readonly #add: StatementSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    try {
      this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      const version = Number((this.#db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
      if (version > SCHEMA_VERSION) throw new NewerDatabaseError(`the service database was written by a newer version (schema ${version})`);
      this.#db.exec(SCHEMA);
      this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      this.#has = this.#db.prepare('SELECT 1 FROM campaigns WHERE slug = ?');
      this.#add = this.#db.prepare('INSERT INTO campaigns (slug, created) VALUES (?, ?)');
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  hasCampaign(slug: string): boolean {
    return this.#has.get(slug) !== undefined;
  }

  addCampaign(slug: string, created: Date): void {
    this.#add.run(slug, created.toISOString());
  }

  /**
   * Records the key that seals from now on. Throws when the one that sealed until now is not among `ids`: with another
   * file of keys no campaign would open.
   */
  useKeys(ids: readonly string[]): void {
    const last = this.#db.prepare('SELECT id FROM service_key').get() as { id: string } | undefined;
    if (last && !ids.includes(last.id)) throw new Error(`the service key ${last.id}, used until now, is missing`);
    this.#db.prepare('INSERT INTO service_key (one, id) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET id = excluded.id').run(ids[0] ?? '');
  }

  close(): void {
    this.#db.close();
  }
}
