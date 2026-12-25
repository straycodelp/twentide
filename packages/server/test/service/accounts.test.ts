// Accounts, signing in and sessions, on a database on disk and a clock of the test's. The limits are in api.test.ts.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMigrations } from 'better-auth/db/migration';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_KEPT_MS, SESSION_IDLE_MS, SESSION_MAX_MS, type Accounts } from '../../src/service/accounts.ts';
import { readEmail, DELETION_REMINDER_MS, ServiceDatabase, SESSION_COOKIE, type Registration, type SignInOptions, type SignIns } from '../../src/service/index.ts';
import { authOptions, OPERATOR_LINK_MS, SIGN_IN_MS } from '../../src/service/sign-in.ts';

const HOUR_MS = 3_600_000;
const SAM = 'sam@example.com';
const KIM = 'kim@example.com';
const CLIENT = '203.0.113.7';
let dir = '';
let path = '';
let database: ServiceDatabase;
let accounts: Accounts;
let signIns: SignIns;

const optionsOf = (registration: Registration, secret = 'S'.repeat(43)): SignInOptions => ({ origin: 'https://play.example', secret, registration, emailsPerDay: 1000 });
const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 1) });
  dir = mkdtempSync(join(tmpdir(), 'twentide-accounts-'));
  path = join(dir, 'service.db');
  database = new ServiceDatabase(path);
  ({ accounts } = database);
  signIns = database.signIns(optionsOf('invite'));
  accounts.invite(SAM);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  database.close();
  rmSync(dir, { recursive: true, force: true });
});

async function ask(email = SAM, from = signIns) {
  const started = await from.start(email, CLIENT);
  if (!started?.mail) throw new Error('no email');
  return { request: started.request, ...started.mail };
}

/** Signs in, and gives the `Cookie` the browser then sends. */
async function enter(email = SAM, from = signIns) {
  const { request, code } = await ask(email, from);
  const entered = await from.withCode(request, code, 'Firefox');
  if (!entered) throw new Error('not signed in');
  return { ...entered, sent: entered.cookie.split(';')[0] ?? '' };
}

const otherThan = (code: string): string => (code === '000000' ? '000001' : '000000');

describe('signing in', () => {
  it('takes the code from the browser that asked', async () => {
    const { request, code } = await ask();
    expect(await signIns.withCode('A'.repeat(43), code, '')).toBeNull();
    expect((await signIns.withCode(request, code, ''))?.account.email).toBe(SAM);
    expect(await signIns.withCode(request, code, '')).toBeNull();
  });

  it('takes the code or the link, once between them', async () => {
    const byCode = await ask();
    expect(await signIns.withCode(byCode.request, byCode.code, '')).not.toBeNull();
    expect(await signIns.withLink(byCode.link, '')).toBeNull();
    const byLink = await ask();
    expect((await signIns.withLink(byLink.link, ''))?.account.email).toBe(SAM);
    expect(await signIns.withLink(byLink.link, '')).toBeNull();
    expect(await signIns.withCode(byLink.request, byLink.code, '')).toBeNull();
  });

  it('leaves the secrets of the other addresses alone', async () => {
    accounts.invite(KIM);
    const kim = await ask(KIM);
    const other = await ask(KIM);
    await enter(SAM);
    expect((await signIns.withLink(kim.link, ''))?.account.email).toBe(KIM);
    expect(await signIns.withLink(other.link, '')).toBeNull();
  });

  it('opens one session for the same secret used twice at once', async () => {
    const byCode = await ask();
    expect((await Promise.all([1, 2].map(() => signIns.withCode(byCode.request, byCode.code, '')))).filter(Boolean)).toHaveLength(1);
    const byLink = await ask();
    expect((await Promise.all([1, 2].map(() => signIns.withLink(byLink.link, '')))).filter(Boolean)).toHaveLength(1);
  });

  it('gives each of the requests made at once its own code, of which the last holds', async () => {
    const [first, second] = await Promise.all([ask(), ask()]);
    expect(await signIns.withCode(first.request, first.code, '')).toBeNull();
    expect(await signIns.withCode(second.request, second.code, '')).not.toBeNull();
  });

  it('lets neither work after ten minutes', async () => {
    const { request, code, link } = await ask();
    later(SIGN_IN_MS + 1);
    expect(await signIns.withCode(request, code, '')).toBeNull();
    expect(await signIns.withLink(link, '')).toBeNull();
  });

  it('stops taking a code after three wrong ones, and still takes the link', async () => {
    const { request, code, link } = await ask();
    for (let i = 0; i < 3; i++) expect(await signIns.withCode(request, otherThan(code), '')).toBeNull();
    expect(await signIns.withCode(request, code, '')).toBeNull();
    expect(await signIns.withLink(link, '')).not.toBeNull();
  });

  it('takes the operator’s link for a day', async () => {
    const link = await signIns.operatorLink(KIM);
    later(OPERATOR_LINK_MS - 1000);
    expect((await signIns.withLink(link, ''))?.account.email).toBe(KIM);
    const late = await signIns.operatorLink(KIM);
    later(OPERATOR_LINK_MS + 1);
    expect(await signIns.withLink(late, '')).toBeNull();
  });

  it('makes an account only when anybody may have one', async () => {
    expect(await signIns.start(KIM, CLIENT)).toEqual({ request: expect.any(String) as string, mail: null });
    expect(accounts.find(KIM)).toBeNull();
    const open = database.signIns(optionsOf('open'));
    expect((await enter(KIM, open)).account).toEqual(accounts.find(KIM));
  });

  it('reads addresses as people write them, and nothing that could add a line to an email', () => {
    expect(readEmail(' Sam@Example.com ')).toBe(SAM);
    for (const wrong of [null, '', 'sam', 'sam@example', 'a@b.c\r\nBcc: d@e.f', 'a@b.c, d@e.f', '<a@b.c>', `${'a'.repeat(250)}@b.it`]) expect(readEmail(wrong), String(wrong)).toBeNull();
  });
});

describe('a session', () => {
  it('lasts while it is used, and a year at most', async () => {
    const { sent } = await enter();
    const start = Date.now();
    while (Date.now() + SESSION_IDLE_MS / 2 < start + SESSION_MAX_MS) {
      expect((await signIns.signedIn(sent))?.account.email).toBe(SAM);
      later(SESSION_IDLE_MS / 2);
    }
    vi.setSystemTime(start + SESSION_MAX_MS + 1);
    expect(await signIns.signedIn(sent)).toBeNull();
    const unused = await enter();
    later(SESSION_IDLE_MS);
    expect(await signIns.signedIn(unused.sent)).toBeNull();
    expect(accounts.sessions(unused.account.id)).toEqual([]);
  });

  it('is closed only by its own account', async () => {
    accounts.invite(KIM);
    const [sam, kim] = [await enter(), await enter(KIM)];
    expect(accounts.closeSession(kim.account.id, sam.session)).toBe(false);
    expect(accounts.stillOpen(sam.session)).toBe(true);
    expect(accounts.closeSession(sam.account.id, sam.session)).toBe(true);
    expect(await signIns.signedIn(sam.sent)).toBeNull();
    expect(accounts.stillOpen(sam.session)).toBe(false);
    expect((await signIns.signedIn(`other=1; ${kim.sent}`))?.account.email).toBe(KIM);
  });

  it('is opened by its signed cookie alone', async () => {
    const { sent } = await enter();
    const token = sent.slice(SESSION_COOKIE.length + 1).split('.')[0] ?? '';
    for (const cookie of [undefined, '', '%', `${SESSION_COOKIE}=`, `${SESSION_COOKIE}=%E0%A4%A`, `${SESSION_COOKIE}=${token}`, `${SESSION_COOKIE}=${token}.${'A'.repeat(43)}%3D`]) expect(await signIns.signedIn(cookie), cookie).toBeNull();
    // As with a copy of the database and no key.
    expect(await database.signIns(optionsOf('invite', 'T'.repeat(43))).signedIn(sent)).toBeNull();
    expect(await signIns.signedIn(sent)).not.toBeNull();
  });

  it('holds when its last use cannot be written', async () => {
    const { session } = await enter();
    later(2 * HOUR_MS);
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const beside = new DatabaseSync(path);
    beside.exec("CREATE TRIGGER full BEFORE UPDATE ON sessions BEGIN SELECT RAISE(FAIL, 'the disk is full'); END");
    expect(accounts.stillOpen(session)).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    beside.close();
  });

  it('leaves in the database nothing that opens it', async () => {
    const { sent } = await enter();
    const { request, code, link } = await ask();
    const beside = new DatabaseSync(path, { readOnly: true });
    const kept = JSON.stringify(['sign_ins', 'verifications', 'sessions'].map((table) => beside.prepare(`SELECT * FROM ${table}`).all()));
    beside.close();
    for (const secret of [request, link, sent.slice(SESSION_COOKIE.length + 1), decodeURIComponent(sent).split('.')[1] ?? '']) expect(kept).not.toContain(secret);
    expect(kept).not.toMatch(new RegExp(`"value":"${code}`));
  });
});

it('forgets the address of who asked to sign in after a day, codes and links included', async () => {
  await signIns.start(KIM, CLIENT);
  await signIns.start(SAM, CLIENT);
  later(24 * HOUR_MS + 1);
  signIns.purge();
  const beside = new DatabaseSync(path);
  try {
    for (const table of ['sign_ins', 'verifications']) expect(beside.prepare(`SELECT COUNT(*) AS kept FROM ${table}`).get(), table).toEqual({ kept: 0 });
  } finally {
    beside.close();
  }
});

it('keeps short the names campaigns give of themselves and of their players', () => {
  const long = 'N'.repeat(1000);
  const { id } = accounts.invite(KIM);
  database.addCampaign('one', long, new Date(), { account: id, operation: 'o' });
  database.players.tie('one', accounts.invite(SAM).id, { person: 'p', name: long });
  expect(database.campaignsOf(id)[0]?.name).toHaveLength(100);
  expect(database.players.of('one', accounts.invite(SAM).id)?.name).toHaveLength(100);
  database.nameCampaign('one', `M${long}`);
  expect(database.campaignsOf(id)[0]?.name).toBe(`M${'N'.repeat(99)}`);
});

it('keeps the record of access for ninety days', async () => {
  const { account, session } = await enter();
  accounts.record({ action: 'signIn', account: account.id, session, client: CLIENT });
  later(ACCESS_KEPT_MS);
  accounts.record({ action: 'signOut', account: account.id, session, client: '203.0.113.8' });
  expect(accounts.accessOf(account.id).map((a) => a.action)).toEqual(['signOut']);
});

describe('the database', () => {
  it('has the tables Better Auth asks for', async () => {
    const beside = new DatabaseSync(path);
    const { toBeCreated, toBeAdded } = await getMigrations(authOptions(beside, optionsOf('invite')));
    expect([toBeCreated, toBeAdded]).toEqual([[], []]);
    beside.close();
  });

  it('opens that of the first version, with its campaigns', () => {
    const older = join(dir, 'older.db');
    const old = new DatabaseSync(older);
    old.exec("CREATE TABLE campaigns (slug TEXT PRIMARY KEY, created TEXT NOT NULL) WITHOUT ROWID; INSERT INTO campaigns VALUES ('a', '2026-12-22T00:00:00.000Z'); PRAGMA user_version = 1");
    old.close();
    for (let i = 0; i < 2; i++) {
      const opened = new ServiceDatabase(older);
      expect(opened.hasCampaign('a')).toBe(true);
      opened.close();
    }
  });

  it('opens that of the fourth version, with who plays where', () => {
    const older = join(dir, 'older.db');
    new ServiceDatabase(older).close();
    const old = new DatabaseSync(older);
    old.exec(`
      ALTER TABLE players DROP COLUMN unlinked;
      ALTER TABLE access DROP COLUMN detail;
      INSERT INTO access (at, action, account) VALUES (1, 'signIn', '1');
      INSERT INTO campaigns (slug, created, name) VALUES ('a', '2026-12-23T00:00:00.000Z', 'The Keep');
      INSERT INTO accounts (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('1', '', '${SAM}', 0, '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z');
      INSERT INTO players (campaign, account, person, name) VALUES ('a', '1', 'p', 'Alice');
      PRAGMA user_version = 4;
    `);
    old.close();
    for (let i = 0; i < 2; i++) {
      const opened = new ServiceDatabase(older);
      expect(opened.players.campaignsOf('1')).toEqual([{ slug: 'a', name: 'The Keep', player: 'Alice' }]);
      expect(opened.accounts.events({ since: 0 })).toMatchObject([{ action: 'signIn', email: SAM, detail: null }]);
      opened.close();
    }
  });

  it('deletes an account with the campaigns only it is the DM of, and nothing of the others', async () => {
    const opened = new ServiceDatabase(join(dir, 'deleted.db'));
    const { accounts, players, plans } = opened;
    const [sam, kim] = [accounts.invite(SAM), accounts.invite('kim@example.com')];
    for (const [slug, maker] of [['mine', sam], ['shared', sam], ['hers', kim]] as const) opened.addCampaign(slug, slug, new Date(), { account: maker.id, operation: slug });
    accounts.addDm('shared', kim.id);
    players.tie('hers', sam.id, { person: 'sam', name: 'Sam' });
    players.tie('mine', kim.id, { person: 'kim', name: 'Kim' });
    plans.give(sam.id, { campaigns: 3, players: null, space: null, until: null });
    accounts.record({ action: 'invite', account: sam.id, session: null, client: null });
    const signIns = opened.signIns(optionsOf('open'));
    await enter(SAM, signIns);
    const waiting = await signIns.start(SAM, 'c');
    accounts.askDeletion(sam.id, 5, 'en');

    expect(() => opened.removeAccount(sam, () => {
      throw new Error('no room');
    })).toThrow('no room');
    expect([accounts.find(SAM), opened.hasCampaign('mine')]).toEqual([sam, true]);

    const marked: string[] = [];
    expect(opened.removeAccount(sam, (slug) => void marked.push(slug))).toEqual(['mine']);
    expect([marked, opened.slugs()]).toEqual([['mine'], ['hers', 'shared']]);
    expect([accounts.find(SAM), accounts.sessions(sam.id), plans.of(sam.id), players.of('hers', sam.id), players.campaignsOf(kim.id), accounts.deletionOf(sam.id)]).toEqual([null, [], null, null, [], null]);
    // The email sent before would make the account again, where anybody may have one.
    expect(await signIns.withCode(waiting?.request ?? '', waiting?.mail?.code ?? '', '')).toBeNull();
    expect(accounts.events({ since: 0, action: 'invite' })).toMatchObject([{ email: null }]);
    opened.close();
  });

  it('leaves nothing of what it deleted in its files, also when another process was reading them', () => {
    const path = join(dir, 'traces.db');
    const opened = new ServiceDatabase(path);
    const found = (text: string): boolean => [path, `${path}-wal`].some((file) => existsSync(file) && readFileSync(file).includes(text));
    const gone = opened.accounts.invite('gone@example.com');
    opened.accounts.invite(SAM);
    opened.addCampaign('gone', 'The Forgotten Keep', new Date(), { account: gone.id, operation: 'one' });
    expect([found('gone@example.com'), found('The Forgotten Keep')]).toEqual([true, true]);

    const reader = new DatabaseSync(path, { readOnly: true });
    reader.exec('BEGIN');
    reader.prepare('SELECT COUNT(*) FROM accounts').get();
    opened.removeAccount(gone, () => {});
    expect(opened.clearTraces()).toBe(false);
    reader.exec('COMMIT');
    reader.close();
    expect(opened.clearTraces()).toBe(true);
    expect([found('gone@example.com'), found('The Forgotten Keep'), found(SAM)]).toEqual([false, false, true]);
    opened.close();
  }, 20_000);

  it('reminds an account once, in the last days before it goes', () => {
    const opened = new ServiceDatabase(join(dir, 'reminded.db'));
    const { id } = opened.accounts.invite(SAM);
    const due = 100 * DELETION_REMINDER_MS;
    opened.accounts.askDeletion(id, due, 'it');
    expect(opened.accounts.takeReminders(due - DELETION_REMINDER_MS - 1)).toEqual([]);
    expect(opened.accounts.takeReminders(due)).toEqual([]);
    expect(opened.accounts.takeReminders(due - DELETION_REMINDER_MS)).toEqual([{ id, email: SAM, due, language: 'it' }]);
    expect(opened.accounts.takeReminders(due - 1)).toEqual([]);
    // Kept and asked again, it is told again.
    opened.accounts.keep(id);
    opened.accounts.askDeletion(id, due, 'en');
    expect(opened.accounts.takeReminders(due - 1)).toHaveLength(1);
    opened.close();
  });

  it('does not tie an account again to a player it was unlinked from until it asks, but to another', () => {
    const opened = new ServiceDatabase(join(dir, 'unlinked.db'));
    const { id } = opened.accounts.invite(SAM);
    opened.addCampaign('a', 'The Keep', new Date(), null);
    expect(opened.players.tie('a', id, { person: 'bob', name: 'Bob' })).toBe(true);
    expect(opened.players.unlink('a', id)).toBe(true);
    expect(opened.players.unlink('a', id)).toBe(false);
    expect(opened.players.tie('a', id, { person: 'bob', name: 'Bob' })).toBe(false);
    expect(opened.players.of('a', id)).toBeNull();
    expect(opened.players.campaignsOf(id)).toEqual([]);
    expect(opened.players.unlinkedFrom(id)).toEqual(['a']);
    expect(opened.players.relink('a', id)).toBe(true);
    expect(opened.players.relink('a', id)).toBe(false);
    expect(opened.players.tie('a', id, { person: 'bob', name: 'Bob' })).toBe(true);
    expect(opened.players.relink('a', id)).toBe(false);
    expect(opened.players.unlink('a', id)).toBe(true);
    expect(opened.players.tie('a', id, { person: 'alice', name: 'Alice' })).toBe(true);
    expect(opened.players.of('a', id)).toEqual({ person: 'alice', name: 'Alice' });
    opened.close();
  });

  it('opens that of the second version, with its accounts and whose the campaigns are', async () => {
    const older = join(dir, 'older.db');
    const old = new DatabaseSync(older);
    old.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE campaigns (slug TEXT PRIMARY KEY, created TEXT NOT NULL, name TEXT NOT NULL DEFAULT '') WITHOUT ROWID;
      CREATE TABLE service_key (one INTEGER PRIMARY KEY CHECK (one = 1), id TEXT NOT NULL);
      CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE sign_ins (request TEXT PRIMARY KEY, email TEXT NOT NULL, code TEXT NOT NULL, link TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, wrong INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE INDEX sign_ins_email ON sign_ins (email, created);
      CREATE TABLE sessions (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE, device TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL) WITHOUT ROWID;
      CREATE INDEX sessions_account ON sessions (account);
      CREATE TABLE roles (campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE, account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (campaign, account)) WITHOUT ROWID;
      CREATE INDEX roles_account ON roles (account);
      CREATE TABLE access (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, action TEXT NOT NULL, account TEXT, session TEXT, client TEXT, campaign TEXT);
      CREATE INDEX access_at ON access (at);
      CREATE TABLE creations (account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE, operation TEXT NOT NULL, campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE, PRIMARY KEY (account, operation)) WITHOUT ROWID;
      INSERT INTO campaigns VALUES ('a', '2026-12-23T00:00:00.000Z', 'The Keep');
      INSERT INTO accounts VALUES ('1', '${SAM}', 1797000000123);
      INSERT INTO sessions VALUES ('s', 't', '1', '', 1, 1);
      INSERT INTO roles VALUES ('a', '1', 'dm');
      INSERT INTO creations VALUES ('1', 'op', 'a');
      PRAGMA user_version = 2;
    `);
    old.close();
    for (let i = 0; i < 2; i++) {
      const opened = new ServiceDatabase(older);
      expect(opened.accounts.invite(SAM)).toEqual({ id: '1', email: SAM });
      expect(opened.campaignsOf('1').map((c) => c.name)).toEqual(['The Keep']);
      expect(opened.madeFor({ account: '1', operation: 'op' })).toBe('a');
      const entered = await enter(SAM, opened.signIns(optionsOf('invite')));
      expect(entered.account.id).toBe('1');
      opened.close();
    }
    const after = new DatabaseSync(older);
    expect(after.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(after.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND (name LIKE '%2' OR sql LIKE '%accounts_2%')").all()).toEqual([]);
    expect(after.prepare('SELECT createdAt FROM accounts').get()).toEqual({ createdAt: new Date(1797000000123).toISOString() });
    after.close();
  });
});

it('says once a day, to whoever runs the service, that the emails of the day are used up', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  const few = database.signIns({ ...optionsOf('invite'), emailsPerDay: 1 });
  expect(await few.start(SAM, CLIENT)).not.toBeNull();
  expect(said).not.toHaveBeenCalled();
  expect(await few.start(SAM, CLIENT)).toBeNull();
  expect(await few.start(KIM, '203.0.113.8')).toBeNull();
  expect(said.mock.calls).toEqual([[expect.stringMatching(/^the emails of the day are used up \(1\)/)]]);
  later(25 * HOUR_MS);
  expect(await few.start(SAM, CLIENT)).not.toBeNull();
  expect(await few.start(SAM, CLIENT)).toBeNull();
  expect(said).toHaveBeenCalledTimes(2);
});
