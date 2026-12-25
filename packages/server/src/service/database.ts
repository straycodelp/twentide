// The service's own database: which campaigns there are, and who may do what (accounts.ts). What is in a campaign
// stays in the database of that campaign.
import { DatabaseSync } from 'node:sqlite';
import { NewerDatabaseError } from '../storage.ts';
import { Accounts, ACCOUNTS_SCHEMA, type Account } from './accounts.ts';
import { Plans, PLANS_SCHEMA } from './plans.ts';
import { Players, PLAYERS_SCHEMA, shortName } from './players.ts';
import { SignIns, type SignInOptions } from './sign-in.ts';

const SCHEMA_VERSION = 8;

/** How long to wait for another process, such as the operator's commands, to finish writing. */
const BUSY_MS = 5000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS campaigns (
    slug TEXT PRIMARY KEY,
    created TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    admitsKnown INTEGER NOT NULL DEFAULT 1
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS service_key (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    id TEXT NOT NULL
  );
  ${ACCOUNTS_SCHEMA}
  ${PLAYERS_SCHEMA}
  ${PLANS_SCHEMA}
  CREATE TABLE IF NOT EXISTS creations (
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    operation TEXT NOT NULL,
    campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE,
    PRIMARY KEY (account, operation)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS campaign_deletions (
    campaign TEXT NOT NULL PRIMARY KEY REFERENCES campaigns (slug) ON DELETE CASCADE,
    due INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS creations_campaign ON creations (campaign);
`;

/** The accounts as version 2 kept them go to the new tables; its sessions, which the new cookie does not carry, end. */
const LEAVE_VERSION_2 = `
  DROP INDEX roles_account;
  DROP INDEX sessions_account;
  DROP INDEX sign_ins_email;
  DROP TABLE sessions;
  DROP TABLE sign_ins;
  ALTER TABLE accounts RENAME TO accounts_2;
  ALTER TABLE roles RENAME TO roles_2;
  ALTER TABLE creations RENAME TO creations_2;
`;
const ENTER_VERSION_3 = `
  INSERT INTO accounts (id, name, email, emailVerified, createdAt, updatedAt)
    SELECT id, '', email, 0, strftime('%Y-%m-%dT%H:%M:%fZ', created / 1000.0, 'unixepoch'), strftime('%Y-%m-%dT%H:%M:%fZ', created / 1000.0, 'unixepoch') FROM accounts_2;
  INSERT INTO roles SELECT campaign, account, role FROM roles_2;
  INSERT INTO creations SELECT account, operation, campaign FROM creations_2;
  DROP TABLE roles_2;
  DROP TABLE creations_2;
  DROP TABLE accounts_2;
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
  /** A new device of an account already playing enters without asking the DM. */
  readonly admitsKnown: boolean
  /** When it is to be deleted; null when it is not. */
  readonly deletion: number | null
}

export class ServiceDatabase {
  readonly accounts: Accounts;
  readonly players: Players;
  readonly plans: Plans;
  readonly #db: DatabaseSync;
  /** What was deleted may still be in the files. True at first: a process that ended may have left some. */
  #traces = true;

  constructor(path: string) {
    this.#db = new DatabaseSync(path, { timeout: BUSY_MS });
    try {
      this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      this.#transaction(() => {
        const version = Number((this.#db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
        if (version > SCHEMA_VERSION) throw new NewerDatabaseError(`the service database was written by a newer version (schema ${version})`);
        if (version === 1) this.#db.exec("ALTER TABLE campaigns ADD COLUMN name TEXT NOT NULL DEFAULT ''");
        if (version >= 1 && version <= 3) this.#db.exec('ALTER TABLE campaigns ADD COLUMN admitsKnown INTEGER NOT NULL DEFAULT 1');
        if (version === 4) this.#db.exec('ALTER TABLE players ADD COLUMN unlinked INTEGER NOT NULL DEFAULT 0');
        if (version >= 1 && version <= 6 && this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'access'").get()) this.#db.exec('ALTER TABLE access ADD COLUMN detail TEXT');
        if (version === 2) this.#db.exec(LEAVE_VERSION_2);
        this.#db.exec(SCHEMA);
        if (version === 2) this.#db.exec(ENTER_VERSION_3);
        this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
      this.accounts = new Accounts(this.#db);
      this.players = new Players(this.#db);
      this.plans = new Plans(this.#db);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  /** Signing in to the accounts kept here. */
  signIns(options: SignInOptions): SignIns {
    return new SignIns(this.#db, this.accounts, options);
  }

  /** Throws when the database cannot be read. */
  check(): void {
    this.#db.prepare('SELECT COUNT(*) FROM campaigns').get();
  }

  hasCampaign(slug: string): boolean {
    return this.#db.prepare('SELECT 1 FROM campaigns WHERE slug = ?').get(slug) !== undefined;
  }

  /** Records the campaign; who made it is its DM. */
  addCampaign(slug: string, name: string, created: Date, maker: Maker | null): void {
    this.#transaction(() => {
      this.#db.prepare('INSERT INTO campaigns (slug, created, name) VALUES (?, ?, ?)').run(slug, created.toISOString(), shortName(name));
      if (!maker) return;
      this.accounts.addDm(slug, maker.account);
      this.#db.prepare('INSERT INTO creations (account, operation, campaign) VALUES (?, ?, ?)').run(maker.account, maker.operation, slug);
    });
  }

  /** The campaigns that go with `account`: those it is the only DM of. */
  goingWith(account: string): string[] {
    return this.#db.prepare("SELECT campaign FROM roles WHERE account = ? AND role = 'dm' AND campaign NOT IN (SELECT campaign FROM roles WHERE account <> ? AND role = 'dm') ORDER BY campaign").all(account, account).map((c) => String(c['campaign']));
  }

  /**
   * Deletes the account and the campaigns that go with it, which it returns. `mark` is told each of them before
   * anything is written: their folders are the caller's to take away.
   */
  removeAccount(account: Account, mark: (slug: string) => void): string[] {
    this.#traces = true;
    return this.#transaction(() => {
      const campaigns = this.goingWith(account.id);
      for (const slug of campaigns) this.#remove(slug, mark);
      this.accounts.remove(account);
      return campaigns;
    });
  }

  /** Has the campaign deleted at `due`, in place of when it was to be. */
  askDeletion(slug: string, due: number): void {
    this.#db.prepare('INSERT INTO campaign_deletions (campaign, due) VALUES (?, ?) ON CONFLICT (campaign) DO UPDATE SET due = excluded.due').run(slug, due);
  }

  /** When the campaign is to be deleted; null when it is not. */
  deletionOf(slug: string): number | null {
    return (this.#db.prepare('SELECT due FROM campaign_deletions WHERE campaign = ?').get(slug)?.['due'] as number | undefined) ?? null;
  }

  /** The campaign is no longer to be deleted; false when it was not. */
  keepCampaign(slug: string): boolean {
    return Number(this.#db.prepare('DELETE FROM campaign_deletions WHERE campaign = ?').run(slug).changes) > 0;
  }

  /** The campaigns whose time to be deleted has come. */
  dueForDeletion(now: number): string[] {
    return this.#db.prepare('SELECT campaign FROM campaign_deletions WHERE due <= ? ORDER BY campaign').all(now).map((c) => String(c['campaign']));
  }

  /** Deletes the campaign; `mark` as for an account. */
  removeCampaign(slug: string, mark: (slug: string) => void): void {
    this.#traces = true;
    this.#transaction(() => this.#remove(slug, mark));
  }

  /**
   * Takes what was deleted out of the files too: SQLite leaves it in the free pages and in the log until it writes
   * over them. False when another process was reading the database: to be tried again.
   */
  clearTraces(): boolean {
    if (!this.#traces) return true;
    this.#db.exec('VACUUM');
    this.#traces = this.#db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.['busy'] !== 0;
    return !this.#traces;
  }

  #remove(slug: string, mark: (slug: string) => void): void {
    mark(slug);
    this.#db.prepare('DELETE FROM campaigns WHERE slug = ?').run(slug);
  }

  /** Follows the name the campaign gives itself, which a restore may change. */
  nameCampaign(slug: string, name: string): void {
    const kept = shortName(name);
    this.#db.prepare('UPDATE campaigns SET name = ? WHERE slug = ? AND name <> ?').run(kept, slug, kept);
  }

  /** The campaign that request made, if it did. */
  madeFor({ account, operation }: Maker): string | null {
    const found = this.#db.prepare('SELECT campaign FROM creations WHERE account = ? AND operation = ?').get(account, operation) as { campaign: string } | undefined;
    return found?.campaign ?? null;
  }

  /** The addresses of every campaign. */
  slugs(): string[] {
    return this.#db.prepare('SELECT slug FROM campaigns ORDER BY slug').all().map((c) => String(c['slug']));
  }

  /** How many campaigns `account` made. */
  madeCount(account: string): number {
    return Number(this.#db.prepare('SELECT COUNT(*) AS made FROM creations WHERE account = ?').get(account)?.['made']);
  }

  /** The campaigns `account` made. */
  madeBy(account: string): string[] {
    return this.#db.prepare('SELECT campaign FROM creations WHERE account = ?').all(account).map((c) => String(c['campaign']));
  }

  /** The account that made a campaign, whose plan it is under; null when none did. */
  makerOf(slug: string): string | null {
    const found = this.#db.prepare('SELECT account FROM creations WHERE campaign = ?').get(slug) as { account: string } | undefined;
    return found?.account ?? null;
  }

  /** The campaigns `account` is a DM of, the newest first. */
  campaignsOf(account: string): CampaignInfo[] {
    const found = this.#db.prepare("SELECT c.slug, c.name, c.created, c.admitsKnown, d.due FROM roles r JOIN campaigns c ON c.slug = r.campaign LEFT JOIN campaign_deletions d ON d.campaign = c.slug WHERE r.account = ? AND r.role = 'dm' ORDER BY c.created DESC").all(account);
    return found.map((c) => ({ slug: String(c['slug']), name: String(c['name']), created: String(c['created']), admitsKnown: c['admitsKnown'] === 1, deletion: c['due'] === null ? null : Number(c['due']) }));
  }

  /** Whether the campaign lets in by itself the new devices of the accounts that play in it. */
  admitsKnown(slug: string): boolean {
    return this.#db.prepare('SELECT admitsKnown FROM campaigns WHERE slug = ?').get(slug)?.['admitsKnown'] === 1;
  }

  admitKnown(slug: string, admits: boolean): void {
    this.#db.prepare('UPDATE campaigns SET admitsKnown = ? WHERE slug = ?').run(Number(admits), slug);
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

  #transaction<T>(work: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }
}
