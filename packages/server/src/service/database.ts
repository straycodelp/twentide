// The service's own database: which campaigns there are, and who may do what (accounts.ts). What is in a campaign
// stays in the database of that campaign.
import { DatabaseSync } from 'node:sqlite';
import { NewerDatabaseError } from '../storage.ts';
import { Accounts, ACCOUNTS_SCHEMA, type Registration } from './accounts.ts';

const SCHEMA_VERSION = 2;

/** How long to wait for another process, such as the operator's commands, to finish writing. */
const BUSY_MS = 5000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS campaigns (
    slug TEXT PRIMARY KEY,
    created TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT ''
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS service_key (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    id TEXT NOT NULL
  );
  ${ACCOUNTS_SCHEMA}
  CREATE TABLE IF NOT EXISTS creations (
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    operation TEXT NOT NULL,
    campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE,
    PRIMARY KEY (account, operation)
  ) WITHOUT ROWID;
`;

/** Who makes a campaign, and the id their browser gave to the request, so that asking again makes no second one. */
export interface Maker {
  readonly account: string
  readonly operation: string
}

export interface CampaignInfo {
  readonly slug: string
  readonly name: string
  readonly created: string
}

export class ServiceDatabase {
  readonly accounts: Accounts;
  readonly #db: DatabaseSync;

  constructor(path: string, registration: Registration = 'invite') {
    this.#db = new DatabaseSync(path, { timeout: BUSY_MS });
    try {
      this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      this.#transaction(() => {
        const version = Number((this.#db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
        if (version > SCHEMA_VERSION) throw new NewerDatabaseError(`the service database was written by a newer version (schema ${version})`);
        if (version === 1) this.#db.exec("ALTER TABLE campaigns ADD COLUMN name TEXT NOT NULL DEFAULT ''");
        this.#db.exec(SCHEMA);
        this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
      this.accounts = new Accounts(this.#db, registration);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  hasCampaign(slug: string): boolean {
    return this.#db.prepare('SELECT 1 FROM campaigns WHERE slug = ?').get(slug) !== undefined;
  }

  /** Records the campaign; who made it is its DM. */
  addCampaign(slug: string, name: string, created: Date, maker: Maker | null): void {
    this.#transaction(() => {
      this.#db.prepare('INSERT INTO campaigns (slug, created, name) VALUES (?, ?, ?)').run(slug, created.toISOString(), name);
      if (!maker) return;
      this.accounts.addDm(slug, maker.account);
      this.#db.prepare('INSERT INTO creations (account, operation, campaign) VALUES (?, ?, ?)').run(maker.account, maker.operation, slug);
    });
  }

  /** The campaign that request made, if it did. */
  madeBy({ account, operation }: Maker): string | null {
    const found = this.#db.prepare('SELECT campaign FROM creations WHERE account = ? AND operation = ?').get(account, operation) as { campaign: string } | undefined;
    return found?.campaign ?? null;
  }

  /** The campaigns `account` is a DM of, the newest first. */
  campaignsOf(account: string): CampaignInfo[] {
    return this.#db.prepare("SELECT c.slug, c.name, c.created FROM roles r JOIN campaigns c ON c.slug = r.campaign WHERE r.account = ? AND r.role = 'dm' ORDER BY c.created DESC").all(account) as unknown as CampaignInfo[];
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

  #transaction(work: () => void): void {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }
}
