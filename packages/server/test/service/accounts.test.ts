// Accounts, signing in and sessions, on a database in memory and a clock of the test's.
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACCESS_KEPT_MS, Accounts, ACCOUNTS_SCHEMA, SESSION_IDLE_MS, SESSION_MAX_MS, SIGN_IN_MS, SIGN_INS_PER_HOUR, WRONG_PER_DAY, WRONG_PER_REQUEST, type Registration } from '../../src/service/accounts.ts';
import { readEmail, ServiceDatabase } from '../../src/service/index.ts';

const HOUR_MS = 3_600_000;
const SAM = 'sam@example.com';
let now = 0;
let db: DatabaseSync;
let accounts: Accounts;

function open(registration: Registration): Accounts {
  db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE campaigns (slug TEXT PRIMARY KEY); ${ACCOUNTS_SCHEMA}`);
  return new Accounts(db, registration, () => now);
}

beforeEach(() => {
  now = Date.UTC(2027, 0, 1);
  accounts = open('invite');
  accounts.invite(SAM);
});

function ask(email = SAM) {
  const started = accounts.startSignIn(email);
  if (!started?.mail) throw new Error('no email');
  return { request: started.request, ...started.mail };
}

function enter(email = SAM) {
  const { request, code } = ask(email);
  const entered = accounts.signInWithCode(request, code, 'Firefox');
  if (!entered) throw new Error('not signed in');
  return entered;
}

const otherThan = (code: string): string => (code === '000000' ? '000001' : '000000');

describe('signing in', () => {
  it('takes the code from the browser that asked, or the link from any, once between them', () => {
    const { request, code, link } = ask();
    expect(accounts.signInWithCode(ask().request, code, '')).toBeNull();
    expect(accounts.signInWithCode(request, code, '')?.account.email).toBe(SAM);
    expect(accounts.signInWithCode(request, code, '')).toBeNull();
    expect(accounts.signInWithLink(link, '')).toBeNull();
    const second = ask();
    expect(accounts.signInWithLink(second.link, '')?.account.email).toBe(SAM);
    expect(accounts.signInWithCode(second.request, second.code, '')).toBeNull();
  });

  it('lets neither work after ten minutes', () => {
    const { request, code, link } = ask();
    now += SIGN_IN_MS;
    expect(accounts.signInWithCode(request, code, '')).toBeNull();
    expect(accounts.signInWithLink(link, '')).toBeNull();
  });

  it('stops taking codes after some wrong ones, and still takes the link', () => {
    const { request, code, link } = ask();
    for (let i = 0; i < WRONG_PER_REQUEST; i++) expect(accounts.signInWithCode(request, otherThan(code), '')).toBeNull();
    expect(accounts.signInWithCode(request, code, '')).toBeNull();
    expect(accounts.signInWithLink(link, '')).not.toBeNull();
  });

  it('counts the wrong codes of an address over a day, whoever typed them', () => {
    for (let i = 0; i < WRONG_PER_DAY; i++) {
      if (i % 2 === 0) now += HOUR_MS;
      const { request, code } = ask();
      accounts.signInWithCode(request, otherThan(code), '');
    }
    const { request, code, link } = ask();
    expect(accounts.signInWithCode(request, code, '')).toBeNull();
    expect(accounts.signInWithLink(link, '')).not.toBeNull();
    now += 24 * HOUR_MS;
    expect(enter().account.email).toBe(SAM);
  });

  it('sends an address only some emails an hour; the operator is not held to it', () => {
    for (let i = 0; i < SIGN_INS_PER_HOUR; i++) ask();
    expect(accounts.startSignIn(SAM)).toBeNull();
    expect(accounts.signInWithLink(accounts.operatorLink(SAM), '')).not.toBeNull();
    now += HOUR_MS;
    ask();
  });

  it('answers an address without an invitation in the same way, and writes to nobody', () => {
    for (let i = 0; i < SIGN_INS_PER_HOUR; i++) expect(accounts.startSignIn('kim@example.com')).toEqual({ request: expect.any(String) as string, mail: null });
    expect(accounts.startSignIn('kim@example.com')).toBeNull();
    accounts = open('open');
    expect(enter('kim@example.com').account.email).toBe('kim@example.com');
  });

  it('reads addresses as people write them, and nothing that could add a line to an email', () => {
    expect(readEmail(' Sam@Example.com ')).toBe(SAM);
    for (const wrong of [null, '', 'sam', 'sam@example', 'a@b.c\r\nBcc: d@e.f', 'a@b.c, d@e.f', '<a@b.c>', `${'a'.repeat(250)}@b.it`]) expect(readEmail(wrong), String(wrong)).toBeNull();
  });
});

describe('a session', () => {
  it('lasts while it is used, and a year at most', () => {
    const { token } = enter();
    const start = now;
    while (now + SESSION_IDLE_MS / 2 < start + SESSION_MAX_MS) {
      expect(accounts.signedIn(token)?.account.email).toBe(SAM);
      now += SESSION_IDLE_MS / 2;
    }
    now = start + SESSION_MAX_MS;
    expect(accounts.signedIn(token)).toBeNull();
    const unused = enter();
    now += SESSION_IDLE_MS;
    expect(accounts.signedIn(unused.token)).toBeNull();
    expect(accounts.sessions(unused.account.id)).toEqual([]);
  });

  it('is closed only by its own account', () => {
    accounts.invite('kim@example.com');
    const [sam, kim] = [enter(), enter('kim@example.com')];
    expect(accounts.closeSession(kim.account.id, sam.session)).toBe(false);
    expect(accounts.stillOpen(sam.session)).toBe(true);
    expect(accounts.closeSession(sam.account.id, sam.session)).toBe(true);
    expect(accounts.signedIn(sam.token)).toBeNull();
    expect(accounts.stillOpen(sam.session)).toBe(false);
    expect(accounts.signedIn(kim.token)?.account.email).toBe('kim@example.com');
  });

  it('leaves in the database nothing that opens it', () => {
    const { request, code, link } = ask();
    const { token } = enter();
    const kept = JSON.stringify([db.prepare('SELECT * FROM sign_ins').all(), db.prepare('SELECT * FROM sessions').all()]);
    for (const secret of [request, code, link, token]) expect(kept).not.toContain(`"${secret}"`);
  });
});

it('keeps the record of access for ninety days', () => {
  const { account, session } = enter();
  accounts.record({ action: 'signIn', account: account.id, session, client: '203.0.113.7' });
  now += ACCESS_KEPT_MS;
  accounts.record({ action: 'signOut', account: account.id, session, client: '203.0.113.8' });
  expect(accounts.accessOf(account.id).map((a) => a.action)).toEqual(['signOut']);
});

it('opens the database of the version before, with its campaigns', () => {
  const dir = mkdtempSync(join(tmpdir(), 'twentide-accounts-'));
  const path = join(dir, 'service.db');
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE campaigns (slug TEXT PRIMARY KEY, created TEXT NOT NULL) WITHOUT ROWID; INSERT INTO campaigns VALUES ('a', '2026-12-22T00:00:00.000Z'); PRAGMA user_version = 1");
  old.close();
  for (let i = 0; i < 2; i++) {
    const database = new ServiceDatabase(path);
    expect(database.hasCampaign('a')).toBe(true);
    database.close();
  }
  rmSync(dir, { recursive: true });
});
