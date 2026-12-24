// Who may use the service: accounts, their sessions, roles and the record of access. How a session begins is in
// sign-in.ts.
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Statements } from './statements.ts';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** A session ends when it is not used for this long, */
export const SESSION_IDLE_MS = 90 * DAY_MS;
/** and in any case this long after signing in. */
export const SESSION_MAX_MS = 365 * DAY_MS;
/** How long an account, or a campaign, waits to be deleted once asked, so that it can still be kept. */
export const DELETION_WAIT_MS = 14 * DAY_MS;
/** How long before it goes an account is reminded. */
export const DELETION_REMINDER_MS = 3 * DAY_MS;
/** How long the record of access is kept: it holds the addresses people connect from. */
export const ACCESS_KEPT_MS = 90 * DAY_MS;
/** How finely the last use of a session is written down. */
const USED_STEP_MS = HOUR_MS;

/** The refusals whose last time is remembered. */
const REFUSALS_KEPT = 10_000;

const ID_BYTES = 16;
const EMAIL_MAX = 254;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

/**
 * The first four tables are those of Better Auth, which writes its dates as ISO 8601. `credentials`, for passwords and
 * other services' accounts, stays empty.
 */
export const ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    emailVerified INTEGER NOT NULL,
    image TEXT,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT NOT NULL PRIMARY KEY,
    expiresAt DATE NOT NULL,
    token TEXT NOT NULL UNIQUE,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL,
    ipAddress TEXT,
    userAgent TEXT,
    userId TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS sessions_userId_idx ON sessions (userId);
  CREATE TABLE IF NOT EXISTS credentials (
    id TEXT NOT NULL PRIMARY KEY,
    accountId TEXT NOT NULL,
    providerId TEXT NOT NULL,
    userId TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    accessToken TEXT,
    refreshToken TEXT,
    idToken TEXT,
    accessTokenExpiresAt DATE,
    refreshTokenExpiresAt DATE,
    scope TEXT,
    password TEXT,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL
  );
  CREATE INDEX IF NOT EXISTS credentials_userId_idx ON credentials (userId);
  CREATE TABLE IF NOT EXISTS verifications (
    id TEXT NOT NULL PRIMARY KEY,
    identifier TEXT NOT NULL,
    value TEXT NOT NULL,
    expiresAt DATE NOT NULL,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL
  );
  CREATE INDEX IF NOT EXISTS verifications_identifier_idx ON verifications (identifier);
  CREATE TABLE IF NOT EXISTS sign_ins (
    id INTEGER PRIMARY KEY,
    request TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    client TEXT NOT NULL,
    created INTEGER NOT NULL,
    mailed INTEGER NOT NULL,
    wrong INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS sign_ins_email ON sign_ins (email, created);
  CREATE INDEX IF NOT EXISTS sign_ins_client ON sign_ins (client, created);
  CREATE INDEX IF NOT EXISTS sign_ins_created ON sign_ins (created);
  CREATE TABLE IF NOT EXISTS roles (
    campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE,
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    PRIMARY KEY (campaign, account)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS roles_account ON roles (account);
  CREATE TABLE IF NOT EXISTS deletions (
    account TEXT NOT NULL PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
    due INTEGER NOT NULL,
    language TEXT NOT NULL,
    reminded INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS access (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    account TEXT,
    session TEXT,
    client TEXT,
    campaign TEXT,
    detail TEXT
  );
  CREATE INDEX IF NOT EXISTS access_at ON access (at);
  CREATE INDEX IF NOT EXISTS access_campaign ON access (campaign);
`;

export interface Account {
  readonly id: string
  readonly email: string
}

/** An account to be reminded that it is about to be deleted. */
export interface Reminder extends Account {
  readonly due: number
  /** That of the page it was asked from. */
  readonly language: string
}

/** A session, and whose it is. */
export interface SignedIn {
  readonly session: string
  readonly account: Account
}

export interface SessionInfo {
  readonly id: string
  /** What the browser says it is. */
  readonly device: string
  /** Where it signed in from, as the limits count the address; null once the record of access forgot it. */
  readonly from: string | null
  readonly created: number
  readonly used: number
}

/** What the record of access keeps. */
export const ACTIONS = [
  'signIn', 'mailFailed', 'wrongCode', 'limit', 'signOut', 'closeSession', 'askDeletion', 'keepAccount', 'deleteAccount',
  'createCampaign', 'importCampaign', 'openCampaign', 'leaveCampaign', 'askCampaignDeletion', 'keepCampaign', 'deleteCampaign', 'playCampaign', 'unlinkCampaign', 'relinkCampaign',
  'admitKnown', 'askKnown', 'admitDevice', 'newInvitation', 'addPack', 'removePack', 'downloadBackup', 'restoreBackup',
  // By whoever runs the service.
  'invite', 'operatorLink', 'changePlan', 'restoreService',
  // Of plans: what was asked and not done, a campaign that can only be read or is written again, what an account has each day.
  'refused', 'readOnly', 'writable', 'usage', 'dropReplaced',
] as const;

/** An event of the record of access. */
export interface Access {
  readonly action: (typeof ACTIONS)[number]
  /** Null when nobody is signed in, and the address typed has no account. */
  readonly account: string | null
  readonly session: string | null
  /** The address, as the limits count it; null for what nobody asked for over a connection. */
  readonly client: string | null
  readonly campaign?: string
  /** What more there is to say, never what is in a campaign. */
  readonly detail?: string
}

/** An event as it is read. */
export interface AccessEvent {
  readonly at: number
  readonly action: Access['action']
  /** The address of the account; null when there is none, or no more. */
  readonly email: string | null
  readonly client: string | null
  readonly campaign: string | null
  readonly detail: string | null
}

/** The events asked for: those of an account, a campaign, an action, or any. */
export interface EventFilter {
  readonly account?: string
  readonly campaign?: string
  readonly action?: Access['action']
  readonly since: number
}

/** The address as accounts are found by, or null when it is not one. */
export function readEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= EMAIL_MAX && EMAIL.test(email) ? email : null;
}

const iso = (at: number): string => new Date(at).toISOString();

export class Accounts {
  readonly #sql: Statements;
  #purged = 0;
  /** When each refusal was last recorded. */
  readonly #refusals = new Map<string, number>();

  constructor(db: DatabaseSync) {
    this.#sql = new Statements(db);
  }

  /** The account of `email`, made if there is none. */
  invite(email: string): Account {
    const now = iso(Date.now());
    this.#sql.run("INSERT INTO accounts (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, '', ?, 0, ?, ?) ON CONFLICT (email) DO NOTHING", randomBytes(ID_BYTES).toString('base64url'), email, now, now);
    const account = this.find(email);
    if (!account) throw new Error('the account was not made');
    return account;
  }

  find(email: string): Account | null {
    return (this.#sql.get('SELECT id, email FROM accounts WHERE email = ?', email) as unknown as Account | undefined) ?? null;
  }

  /** Every account, by address. */
  all(): Account[] {
    return this.#sql.all('SELECT id, email FROM accounts ORDER BY email') as unknown as Account[];
  }

  /** Whether a session found before still holds; being asked is a use of it. */
  stillOpen(session: string): boolean {
    const now = Date.now();
    const found = this.#sql.get('SELECT updatedAt FROM sessions WHERE id = ? AND updatedAt > ? AND expiresAt > ?', session, iso(now - SESSION_IDLE_MS), iso(now)) as { updatedAt: string } | undefined;
    if (found && now - Date.parse(found.updatedAt) >= USED_STEP_MS) this.#used(session, now);
    return found !== undefined;
  }

  /** Not written, the session only ends sooner: it is written at the next use. */
  #used(session: string, now: number): void {
    try {
      this.#sql.run('UPDATE sessions SET updatedAt = ? WHERE id = ?', iso(now), session);
    } catch (error) {
      console.error('the last use of a session was not written:', error);
    }
  }

  /** The open sessions of an account, the one used last first. */
  sessions(account: string): SessionInfo[] {
    const now = Date.now();
    const found = this.#sql.all('SELECT id, userAgent, createdAt, updatedAt FROM sessions WHERE userId = ? AND updatedAt > ? AND expiresAt > ? ORDER BY updatedAt DESC, createdAt DESC', account, iso(now - SESSION_IDLE_MS), iso(now));
    const from = new Map(this.#sql.all("SELECT session, client FROM access WHERE account = ? AND action = 'signIn'", account).map((a) => [a['session'], String(a['client'])]));
    return found.map((s) => ({ id: String(s['id']), device: String(s['userAgent'] ?? ''), from: from.get(s['id'] ?? null) ?? null, created: Date.parse(String(s['createdAt'])), used: Date.parse(String(s['updatedAt'])) }));
  }

  /** Closes a session of `account`; false when it has none of that id. */
  closeSession(account: string, session: string): boolean {
    return this.#sql.run('DELETE FROM sessions WHERE id = ? AND userId = ?', session, account) > 0;
  }

  /** What was sent to `email` signs nobody in any more. */
  voidSecrets(email: string): void {
    this.#sql.run(
      "DELETE FROM verifications WHERE CASE WHEN identifier LIKE 'magic-link:%' THEN json_extract(value, '$.email') = ? ELSE identifier = ? END",
      email,
      `sign-in-otp-${email}`,
    );
  }

  /** Has the account deleted at `due`, and reminded in `language`, unless it already waits for that; returns when it goes. */
  askDeletion(account: string, due: number, language: string): number {
    this.#sql.run('INSERT INTO deletions (account, due, language) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', account, due, language);
    return this.deletionOf(account) ?? due;
  }

  /** The account is no longer to be deleted; false when it was not. */
  keep(account: string): boolean {
    return this.#sql.run('DELETE FROM deletions WHERE account = ?', account) > 0;
  }

  /** When the account is to be deleted; null when it is not. */
  deletionOf(account: string): number | null {
    return (this.#sql.get('SELECT due FROM deletions WHERE account = ?', account)?.['due'] as number | undefined) ?? null;
  }

  /** The accounts whose time to be deleted has come. */
  dueForDeletion(now: number): Account[] {
    return this.#sql.all('SELECT a.id, a.email FROM deletions d JOIN accounts a ON a.id = d.account WHERE d.due <= ?', now) as unknown as Account[];
  }

  /** The accounts soon to be deleted and not reminded yet, which from now on count as reminded. */
  takeReminders(now: number): Reminder[] {
    const found = this.#sql.all('SELECT a.id, a.email, d.due, d.language FROM deletions d JOIN accounts a ON a.id = d.account WHERE d.reminded = 0 AND d.due > ? AND d.due <= ?', now, now + DELETION_REMINDER_MS) as unknown as Reminder[];
    for (const { id } of found) this.#sql.run('UPDATE deletions SET reminded = 1 WHERE account = ?', id);
    return found;
  }

  /** Forgets the account, its sessions and its roles. The record of access keeps its events, which no longer say whose they are. */
  remove({ id, email }: Account): void {
    this.voidSecrets(email);
    this.#sql.run('DELETE FROM accounts WHERE id = ?', id);
  }

  /** Closes every session, and voids every code and link sent. */
  closeAll(): void {
    for (const table of ['sessions', 'verifications', 'sign_ins']) this.#sql.run(`DELETE FROM ${table}`);
  }

  /** Makes `account` a DM of the campaign. */
  addDm(campaign: string, account: string): void {
    this.#sql.run("INSERT INTO roles (campaign, account, role) VALUES (?, ?, 'dm') ON CONFLICT DO NOTHING", campaign, account);
  }

  isDm(campaign: string, account: string): boolean {
    return this.#sql.get("SELECT 1 FROM roles WHERE campaign = ? AND account = ? AND role = 'dm'", campaign, account) !== undefined;
  }

  /** Writes an event in the record of access. */
  record({ action, account, session, client, campaign, detail }: Access): void {
    const now = Date.now();
    this.#purge(now);
    this.#sql.run('INSERT INTO access (at, action, account, session, client, campaign, detail) VALUES (?, ?, ?, ?, ?, ?, ?)', now, action, account, session, client, campaign ?? null, detail ?? null);
  }

  /** Writes that a client met a limit. */
  recordLimit(client: string): void {
    this.#recordOnce(client, { action: 'limit', account: null, session: null, client });
  }

  /** Writes that something asked for was not done, and why. */
  recordRefused(event: Omit<Access, 'action'> & { readonly detail: string }): void {
    this.#recordOnce([event.account, event.campaign, event.detail].join(' '), { ...event, action: 'refused' });
  }

  /**
   * Writes a refusal once an hour at most: whoever goes on trying does not fill the record. Never throws: what is
   * refused is refused, written or not.
   */
  #recordOnce(key: string, event: Access): void {
    const now = Date.now();
    if (now - (this.#refusals.get(key) ?? -Infinity) < HOUR_MS) return;
    try {
      this.record(event);
      if (this.#refusals.size >= REFUSALS_KEPT) this.#refusals.clear();
      this.#refusals.set(key, now);
    } catch (error) {
      console.error('a refusal was not written:', error);
    }
  }

  /** Why the record says a campaign can only be read; null when it says nothing of the kind. */
  readOnlyOf(campaign: string): string | null {
    const last = this.#sql.get("SELECT action, detail FROM access WHERE campaign = ? AND action IN ('readOnly', 'writable') ORDER BY id DESC LIMIT 1", campaign);
    return last?.['action'] === 'readOnly' ? String(last['detail']) : null;
  }

  /** The accounts whose use was written since then. */
  measuredSince(since: number): ReadonlySet<string> {
    return new Set(this.#sql.all("SELECT account FROM access WHERE action = 'usage' AND at >= ?", since).map((a) => String(a['account'])));
  }

  /** The events `filter` asks for, in the order they happened. */
  events({ account, campaign, action, since }: EventFilter): AccessEvent[] {
    const [ofAccount, ofCampaign, ofAction] = [account ?? null, campaign ?? null, action ?? null];
    return this.#sql.all(
      `SELECT a.at, a.action, o.email, a.client, a.campaign, a.detail FROM access a LEFT JOIN accounts o ON o.id = a.account
        WHERE a.at >= ? AND (? IS NULL OR a.account = ?) AND (? IS NULL OR a.campaign = ?) AND (? IS NULL OR a.action = ?) ORDER BY a.id`,
      since, ofAccount, ofAccount, ofCampaign, ofCampaign, ofAction, ofAction,
    ) as unknown as AccessEvent[];
  }

  /** Whether the account of an address signed in from this client, as far as the record of access goes back. */
  hasSignedInFrom(email: string, client: string): boolean {
    return this.#sql.get("SELECT 1 FROM access x JOIN accounts a ON a.id = x.account WHERE a.email = ? AND x.client = ? AND x.action = 'signIn' LIMIT 1", email, client) !== undefined;
  }

  /** The events of an account, the latest first. */
  accessOf(account: string): (Access & { readonly at: number })[] {
    return this.#sql.all('SELECT at, action, account, session, client, campaign FROM access WHERE account = ? ORDER BY id DESC', account) as unknown as (Access & { readonly at: number })[];
  }

  /** Forgets, at most once an hour, what is over. */
  #purge(now: number): void {
    if (now - this.#purged < HOUR_MS) return;
    this.#purged = now;
    this.#sql.run('DELETE FROM sessions WHERE updatedAt <= ? OR expiresAt <= ?', iso(now - SESSION_IDLE_MS), iso(now));
    this.#sql.run('DELETE FROM access WHERE at <= ?', now - ACCESS_KEPT_MS);
  }
}
