// Who may use the service: accounts, signing in, sessions, roles and the record of access. Every secret given out is
// kept as its hash, so a copy of the database opens nothing.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue, StatementSync } from 'node:sqlite';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long the code and the link of an email are good for. */
export const SIGN_IN_MS = 10 * MINUTE_MS;
/** Emails asked for one address in an hour. */
export const SIGN_INS_PER_HOUR = 5;
/** Wrong codes one request takes. */
export const WRONG_PER_REQUEST = 5;
/** Wrong codes an address takes in a day, whoever types them: past them only the link signs in. */
export const WRONG_PER_DAY = 10;
/** A session ends when it is not used for this long, */
export const SESSION_IDLE_MS = 90 * DAY_MS;
/** and in any case this long after signing in. */
export const SESSION_MAX_MS = 365 * DAY_MS;
/** How long the record of access is kept: it holds the addresses people connect from. */
export const ACCESS_KEPT_MS = 90 * DAY_MS;
/** How finely the last use of a session is written down. */
const USED_STEP_MS = HOUR_MS;

const SECRET_BYTES = 32;
const ID_BYTES = 16;
const CODE_DIGITS = 6;
const EMAIL_MAX = 254;
const DEVICE_MAX = 200;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

export const ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS sign_ins (
    request TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    link TEXT NOT NULL UNIQUE,
    created INTEGER NOT NULL,
    wrong INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS sign_ins_email ON sign_ins (email, created);
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    device TEXT NOT NULL,
    created INTEGER NOT NULL,
    used INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account);
  CREATE TABLE IF NOT EXISTS roles (
    campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE,
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    PRIMARY KEY (campaign, account)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS roles_account ON roles (account);
  CREATE TABLE IF NOT EXISTS access (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    action TEXT NOT NULL,
    account TEXT,
    session TEXT,
    client TEXT,
    campaign TEXT
  );
  CREATE INDEX IF NOT EXISTS access_at ON access (at);
`;

/** Who gets an account by signing in: only those the operator invited, or anybody. */
export type Registration = 'invite' | 'open';

export interface Account {
  readonly id: string
  readonly email: string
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
  readonly created: number
  readonly used: number
}

/** What an email to sign in carries. */
export interface SignInSecrets {
  readonly email: string
  readonly code: string
  readonly link: string
}

/** An event of the record of access. */
export interface Access {
  readonly action: 'signIn' | 'signOut' | 'closeSession' | 'createCampaign' | 'openCampaign' | 'leaveCampaign'
  readonly account: string
  readonly session: string
  /** The address, as the limits count it. */
  readonly client: string
  readonly campaign?: string
}

const hash = (text: string): string => createHash('sha256').update(text).digest('base64url');
const secret = (bytes = SECRET_BYTES): string => randomBytes(bytes).toString('base64url');
/** Six digits are soon tried: hashed with the request's own secret, which is not stored. */
const codeHash = (request: string, code: string): string => hash(`${request}/${code}`);
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The address as accounts are found by, or null when it is not one. */
export function readEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= EMAIL_MAX && EMAIL.test(email) ? email : null;
}

type Row = Record<string, SQLOutputValue>;

export class Accounts {
  readonly #db: DatabaseSync;
  readonly #registration: Registration;
  readonly #now: () => number;
  readonly #statements = new Map<string, StatementSync>();
  #purged = 0;

  constructor(db: DatabaseSync, registration: Registration, now: () => number = Date.now) {
    this.#db = db;
    this.#registration = registration;
    this.#now = now;
  }

  /** The account of `email`, made if there is none. */
  invite(email: string): Account {
    this.#run('INSERT INTO accounts (id, email, created) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING', secret(ID_BYTES), email, this.#now());
    const account = this.#accountOf(email);
    if (!account) throw new Error('the account was not made');
    return account;
  }

  /**
   * A request to sign in: `request` goes back to the browser that asked, whose code it is; `mail` to the address, or
   * to nobody when it may not have an account. The browser must not be told which. Null: too many for this address.
   */
  startSignIn(email: string): { readonly request: string, readonly mail: SignInSecrets | null } | null {
    const now = this.#now();
    this.#purge(now);
    const { asked } = this.#get('SELECT COUNT(*) AS asked FROM sign_ins WHERE email = ? AND created > ?', email, now - HOUR_MS) as { asked: number };
    if (asked >= SIGN_INS_PER_HOUR) return null;
    return this.#newSignIn(email, now);
  }

  /** A link to sign in given by the operator, who is not held to the limits. */
  operatorLink(email: string): string {
    this.invite(email);
    const { mail } = this.#newSignIn(email, this.#now());
    if (!mail) throw new Error('the link was not made');
    return mail.link;
  }

  #newSignIn(email: string, now: number): { readonly request: string, readonly mail: SignInSecrets | null } {
    const request = secret();
    const link = secret();
    const code = String(randomInt(10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0');
    this.#run('INSERT INTO sign_ins (request, email, code, link, created) VALUES (?, ?, ?, ?, ?)', hash(request), email, codeHash(request, code), hash(link), now);
    return { request, mail: this.#mayEnter(email) ? { email, code, link } : null };
  }

  /** Signs in the browser that asked, with the code of the email. */
  signInWithCode(request: string, code: string, device: string): (SignedIn & { readonly token: string }) | null {
    const now = this.#now();
    const id = hash(request);
    const found = this.#get('SELECT email, code, wrong FROM sign_ins WHERE request = ? AND used = 0 AND created > ?', id, now - SIGN_IN_MS) as { email: string, code: string, wrong: number } | undefined;
    if (!found || found.wrong >= WRONG_PER_REQUEST) return null;
    const { wrong } = this.#get('SELECT SUM(wrong) AS wrong FROM sign_ins WHERE email = ? AND created > ?', found.email, now - DAY_MS) as { wrong: number };
    if (wrong >= WRONG_PER_DAY) return null;
    if (!same(found.code, codeHash(request, code))) {
      this.#run('UPDATE sign_ins SET wrong = wrong + 1 WHERE request = ?', id);
      return null;
    }
    return this.#enter(id, found.email, device, now);
  }

  /** Signs in the browser that opened the link of the email. */
  signInWithLink(link: string, device: string): (SignedIn & { readonly token: string }) | null {
    const now = this.#now();
    const found = this.#get('SELECT request, email FROM sign_ins WHERE link = ? AND used = 0 AND created > ?', hash(link), now - SIGN_IN_MS) as { request: string, email: string } | undefined;
    return found ? this.#enter(found.request, found.email, device, now) : null;
  }

  /** The code and the link are one use between them. */
  #enter(request: string, email: string, device: string, now: number): (SignedIn & { readonly token: string }) | null {
    this.#run('UPDATE sign_ins SET used = 1 WHERE request = ?', request);
    if (!this.#mayEnter(email)) return null;
    const account = this.invite(email);
    const session = secret(ID_BYTES);
    const token = secret();
    this.#run('INSERT INTO sessions (id, token, account, device, created, used) VALUES (?, ?, ?, ?, ?, ?)', session, hash(token), account.id, device.slice(0, DEVICE_MAX), now, now);
    return { session, token, account };
  }

  /** Whose session `token` is, or null when it is over. */
  signedIn(token: string): SignedIn | null {
    const found = this.#get(
      'SELECT s.id, s.account, a.email FROM sessions s JOIN accounts a ON a.id = s.account WHERE s.token = ?',
      hash(token),
    ) as { id: string, account: string, email: string } | undefined;
    if (!found || !this.stillOpen(found.id)) return null;
    return { session: found.id, account: { id: found.account, email: found.email } };
  }

  /** Whether a session found before still holds; being asked is a use of it. */
  stillOpen(session: string): boolean {
    const now = this.#now();
    const found = this.#get('SELECT used FROM sessions WHERE id = ? AND used > ? AND created > ?', session, now - SESSION_IDLE_MS, now - SESSION_MAX_MS) as { used: number } | undefined;
    if (found && now - found.used >= USED_STEP_MS) this.#run('UPDATE sessions SET used = ? WHERE id = ?', now, session);
    return found !== undefined;
  }

  /** The open sessions of an account, the one used last first. */
  sessions(account: string): SessionInfo[] {
    const now = this.#now();
    return this.#all('SELECT id, device, created, used FROM sessions WHERE account = ? AND used > ? AND created > ? ORDER BY used DESC, created DESC', account, now - SESSION_IDLE_MS, now - SESSION_MAX_MS) as unknown as SessionInfo[];
  }

  /** Closes a session of `account`; false when it has none of that id. */
  closeSession(account: string, session: string): boolean {
    return this.#run('DELETE FROM sessions WHERE id = ? AND account = ?', session, account) > 0;
  }

  /** Makes `account` a DM of the campaign. */
  addDm(campaign: string, account: string): void {
    this.#run("INSERT INTO roles (campaign, account, role) VALUES (?, ?, 'dm') ON CONFLICT DO NOTHING", campaign, account);
  }

  isDm(campaign: string, account: string): boolean {
    return this.#get("SELECT 1 FROM roles WHERE campaign = ? AND account = ? AND role = 'dm'", campaign, account) !== undefined;
  }

  /** Writes an event in the record of access. */
  record({ action, account, session, client, campaign }: Access): void {
    const now = this.#now();
    this.#purge(now);
    this.#run('INSERT INTO access (at, action, account, session, client, campaign) VALUES (?, ?, ?, ?, ?, ?)', now, action, account, session, client, campaign ?? null);
  }

  /** The events of an account, the latest first. */
  accessOf(account: string): (Access & { readonly at: number })[] {
    return this.#all('SELECT at, action, account, session, client, campaign FROM access WHERE account = ? ORDER BY id DESC', account) as unknown as (Access & { readonly at: number })[];
  }

  #accountOf(email: string): Account | undefined {
    return this.#get('SELECT id, email FROM accounts WHERE email = ?', email) as unknown as Account | undefined;
  }

  #mayEnter(email: string): boolean {
    return this.#registration === 'open' || this.#accountOf(email) !== undefined;
  }

  /** Forgets, at most once an hour, what is over. */
  #purge(now: number): void {
    if (now - this.#purged < HOUR_MS) return;
    this.#purged = now;
    this.#run('DELETE FROM sign_ins WHERE created <= ?', now - DAY_MS);
    this.#run('DELETE FROM sessions WHERE used <= ? OR created <= ?', now - SESSION_IDLE_MS, now - SESSION_MAX_MS);
    this.#run('DELETE FROM access WHERE at <= ?', now - ACCESS_KEPT_MS);
  }

  #prepare(sql: string): StatementSync {
    const known = this.#statements.get(sql) ?? this.#db.prepare(sql);
    this.#statements.set(sql, known);
    return known;
  }

  #get(sql: string, ...values: (string | number)[]): Row | undefined {
    return this.#prepare(sql).get(...values);
  }

  #all(sql: string, ...values: (string | number)[]): Row[] {
    return this.#prepare(sql).all(...values);
  }

  /** The rows changed. */
  #run(sql: string, ...values: (string | number | null)[]): number {
    return Number(this.#prepare(sql).run(...values).changes);
  }
}
