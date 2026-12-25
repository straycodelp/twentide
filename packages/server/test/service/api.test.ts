// Signing in and the account over real HTTP; the campaigns are not opened.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api, API_PATH } from '../../src/service/api.ts';
import { CampaignRefused } from '../../src/service/campaigns.ts';
import { SERVICE_LIMITS, ServiceDatabase, SESSION_COOKIE, NO_LIMITS, PlanRefused, DELETION_WAIT_MS, type DeletionMail, type PlanUse, type SignInMail } from '../../src/service/index.ts';
import { ASKED_PER_DAY, ASKED_PER_DAY_BY_ALL, ASKED_PER_DAY_PAST_ALL, ASKED_PER_HOUR, ASKED_PER_HOUR_BY_ALL, WRONG_PER_DAY } from '../../src/service/sign-in.ts';

const ORIGIN = 'https://play.example';
const OPERATION = 'A'.repeat(22);
const EMAILS_PER_DAY = SERVICE_LIMITS.emailsPerDay;
const HOUR_MS = 3_600_000;
/** A client of the test's, in place of an address. */
const CLIENT = 'x-test-client';
const SAM = 'sam@example.com';
let dir = '';
let database: ServiceDatabase;
let server: Server;
let sent: SignInMail[];
let deletions: DeletionMail[];
let tries: number;
let changes: number;
let lost: Error | null;
const closed = vi.fn();
const create = vi.fn();
const invitation = vi.fn();
const deleteDue = vi.fn();
const planUse = (): PlanUse => ({ plan: { ...NO_LIMITS, campaigns: 3 }, campaigns: 1, space: 5, lapsed: false });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 1) });
  dir = mkdtempSync(join(tmpdir(), 'twentide-api-'));
  database = new ServiceDatabase(join(dir, 'service.db'));
  database.accounts.invite('sam@example.com');
  sent = [];
  deletions = [];
  tries = 1000;
  changes = 1000;
  lost = null;
  closed.mockReset();
  deleteDue.mockReset();
  create.mockReset().mockResolvedValue({ slug: 'made', again: false });
  invitation.mockReset().mockResolvedValue(null);
  const signIns = database.signIns({ origin: ORIGIN, secret: 'S'.repeat(43), registration: 'invite', emailsPerDay: EMAILS_PER_DAY });
  const api = new Api({ database, signIns, origin: ORIGIN, mailer: async (mail) => {
    if (lost) throw lost;
    sent.push(mail);
  }, mailDeletion: async (mail) => void deletions.push(mail), clientOf: ({ headers }) => String(headers[CLIENT] ?? '203.0.113.7'), mayTry: () => tries-- > 0, mayChange: () => changes-- > 0, create, importBackup: async () => ({ slug: 'imported', again: false }), invitation, planUse, deleteDue, isCrowdedOut: (slug) => slug === 'waits', closed });
  server = createServer((request, response) => void api.answer(request, response, (request.url ?? '').slice(API_PATH.length)));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});

afterEach(async () => {
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  database.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  readonly status: number
  readonly cookie: string | undefined
  readonly body: Record<string, unknown>
}

/** Not `fetch`: it does not let a test choose Origin and Cookie. */
function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const { port } = server.address() as AddressInfo;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((done, fail) => {
    const request = httpRequest({ host: '127.0.0.1', port, method, path: `${API_PATH}${path}`, headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers } }, async (response) => {
      let got = '';
      for await (const part of response) got += String(part);
      done({ status: response.statusCode ?? 0, cookie: response.headers['set-cookie']?.[0], body: JSON.parse(got) as Record<string, unknown> });
    });
    request.once('error', fail);
    request.end(text);
  });
}

/** Signs in a browser that has the cookie of `headers`, or none. */
async function signIn(headers: Record<string, string> = {}, email = 'Sam@example.com'): Promise<{ readonly cookie: string }> {
  const { body } = await call('POST', 'sign-in', { email });
  const { cookie = '' } = await call('POST', 'sign-in/code', { request: body['request'], code: sent.at(-1)?.code }, headers);
  return { cookie: cookie.split(';')[0] ?? '' };
}

it('signs in with a code, says whose account it is, and signs out', async () => {
  const { body } = await call('POST', 'sign-in', { email: 'sam@example.com' });
  expect(sent[0]?.link).toMatch(/^https:\/\/play\.example\/sign-in#t=[A-Za-z]{32}$/);
  expect(JSON.stringify(body)).not.toContain(sent[0]?.code);
  const entered = await call('POST', 'sign-in/code', { request: body['request'], code: sent[0]?.code });
  expect(entered.cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9]{32}\\.[\\w%]+; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Strict$`));
  const cookie = entered.cookie?.split(';')[0] ?? '';
  expect(await call('GET', 'account', undefined, { cookie: `other=1; ${cookie}` })).toMatchObject({ status: 200, body: { email: 'sam@example.com', campaigns: [], sessions: [{ current: true }] } });
  expect((await call('POST', 'sign-out', {}, { cookie })).cookie).toContain('Max-Age=0');
  expect(closed).toHaveBeenCalledTimes(1);
  expect(await call('GET', 'account', undefined, { cookie })).toMatchObject({ status: 401 });
});

it('signs in with the link, only when the page confirms it', async () => {
  await call('POST', 'sign-in', { email: 'sam@example.com' });
  const token = sent[0]?.link.split('#t=')[1];
  expect((await call('GET', 'sign-in/link', undefined)).status).toBe(404);
  expect((await call('POST', 'sign-in/link', { token })).status).toBe(200);
  expect(await call('POST', 'sign-in/link', { token })).toMatchObject({ status: 401, cookie: undefined });
});

it('says when and from where each session signed in, for as long as the record of access knows', async () => {
  const session = await signIn();
  const from = async (): Promise<unknown> => ((await call('GET', 'account', undefined, session)).body as { sessions: unknown[] }).sessions[0];
  expect(await from()).toMatchObject({ from: '203.0.113.7', created: Date.UTC(2027, 0, 1) });
  for (const days of [60, 31]) {
    vi.setSystemTime(Date.now() + days * 24 * HOUR_MS);
    await from();
  }
  await signIn();
  expect(await from()).toMatchObject({ from: '203.0.113.7' });
  const { sessions } = (await call('GET', 'account', undefined, session)).body as { sessions: { current: boolean, from: string | null }[] };
  expect(sessions.find((s) => s.current)?.from).toBeNull();
});

it('answers an address without an account in the same way', async () => {
  const known = await call('POST', 'sign-in', { email: 'sam@example.com' });
  const unknown = await call('POST', 'sign-in', { email: 'kim@example.com' });
  expect([unknown.status, Object.keys(unknown.body)]).toEqual([known.status, Object.keys(known.body)]);
  expect(sent.map((m) => m.email)).toEqual(['sam@example.com']);
});

it('writes an email in the language of the page, English unless it says so', async () => {
  for (const language of ['it', 'en', 'xx', undefined]) await call('POST', 'sign-in', { email: SAM, language });
  expect(sent.map((m) => m.language)).toEqual(['it', 'en', 'en', 'en']);
});

it('writes down an email that did not go, and answers as if it had', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  lost = Object.assign(new Error('no'), { code: 'EAUTH', responseCode: 535 });
  expect((await call('POST', 'sign-in', { email: SAM })).status).toBe(200);
  await vi.waitFor(() => expect(database.accounts.events({ since: 0, action: 'mailFailed' })).toMatchObject([{ email: SAM, detail: 'EAUTH 535' }]));
  said.mockRestore();
});

it('gives a browser one session: signing in again takes the place of the one it had', async () => {
  database.accounts.invite('kim@example.com');
  const status = async (session: { readonly cookie: string }): Promise<number> => (await call('GET', 'account', undefined, session)).status;
  const phone = await signIn();
  const first = await signIn();
  const second = await signIn(first);
  expect(await Promise.all([phone, first, second].map(status))).toEqual([200, 401, 200]);
  expect((await call('GET', 'account', undefined, second)).body['sessions']).toHaveLength(2);
  expect(closed).toHaveBeenCalledTimes(1);
  expect(database.accounts.events({ since: 0, action: 'closeSession' })).toMatchObject([{ email: SAM, detail: 'replaced' }]);

  const other = await signIn(second, 'kim@example.com');
  expect(await Promise.all([second, other].map(status))).toEqual([401, 200]);
});

it('keeps the session of a browser whose sign-in is refused', async () => {
  const session = await signIn();
  expect((await call('POST', 'sign-in/link', { token: 'nothing' }, session)).status).toBe(401);
  expect((await call('GET', 'account', undefined, session)).status).toBe(200);
});

it('closes the other sessions, or one, and ends what they hold open', async () => {
  const [first, second, third] = [await signIn(), await signIn(), await signIn()];
  const { sessions } = (await call('GET', 'account', undefined, first)).body as { sessions: { id: string, current: boolean }[] };
  const other = sessions.find((s) => !s.current)?.id;
  expect((await call('POST', 'sessions/close', { session: other }, first)).status).toBe(200);
  expect(closed.mock.calls).toEqual([[other]]);
  expect((await call('POST', 'sessions/close', { session: other }, first)).status).toBe(404);
  await call('POST', 'sessions/close', { others: true }, first);
  expect(await Promise.all([first, second, third].map(async (s) => (await call('GET', 'account', undefined, s)).status))).toEqual([200, 401, 401]);
});

it('refuses what does not come from its own page, and what it cannot read', async () => {
  const session = await signIn();
  for (const origin of ['https://evil.example', 'null', `${ORIGIN}.evil.example`]) expect((await call('POST', 'sign-out', {}, { ...session, origin })).status, origin).toBe(403);
  expect((await call('POST', 'sign-out', {}, { ...session, 'content-type': 'text/plain' })).status).toBe(415);
  for (const body of ['', '[]', 'null', '{']) expect((await call('POST', 'sign-in', body)).status, body).toBe(400);
  expect((await call('POST', 'sign-in', { email: 'x'.repeat(20_000) })).status).toBe(413);
  expect((await call('POST', 'sign-in/code', { request: 1, code: [] })).status).toBe(400);
  for (const path of ['constructor', '', 'account/']) expect((await call('GET', path)).status, path).toBe(404);
  expect((await call('GET', 'account', undefined, session)).status).toBe(200);
});

it('limits the attempts of a client, whatever they are', async () => {
  tries = 2;
  const { body } = await call('POST', 'sign-in', { email: 'sam@example.com' });
  expect((await call('POST', 'sign-in/code', { request: body['request'], code: '' })).status).toBe(401);
  expect((await call('POST', 'sign-in/code', { request: body['request'], code: sent[0]?.code })).status).toBe(429);
  expect((await call('POST', 'sign-in', { email: 'sam@example.com' })).status).toBe(429);
});

it('makes a campaign only for who is signed in, naming who asks', async () => {
  const input = { operation: OPERATION, name: ' Keep ', dmName: 'Sam' };
  expect((await call('POST', 'campaigns', input)).status).toBe(401);
  const session = await signIn();
  for (const wrong of [{ operation: 'x' }, { name: '' }, { dmName: 3 }]) expect((await call('POST', 'campaigns', { ...input, ...wrong }, session)).status).toBe(400);
  expect(create).not.toHaveBeenCalled();
  expect(await call('POST', 'campaigns', input, session)).toMatchObject({ status: 200, body: { slug: 'made' } });
  expect(create.mock.calls).toEqual([[{ name: 'Keep', dmName: 'Sam' }, { account: database.accounts.invite('sam@example.com').id, operation: OPERATION }]]);
});

it('says what in the plan does not allow a campaign, and what the plan is', async () => {
  const session = await signIn();
  for (const limit of ['campaigns', 'space', 'lapsed'] as const) {
    create.mockRejectedValue(new PlanRefused(limit));
    expect(await call('POST', 'campaigns', { operation: OPERATION, name: 'Keep', dmName: 'Sam' }, session)).toMatchObject({ status: 403, body: { error: limit } });
  }
  expect((await call('GET', 'account', undefined, session)).body['plan']).toEqual({ campaigns: { used: 1, max: 3 }, players: null, space: { used: 5, max: null }, until: null, lapsed: false });
});

it('has an account deleted after some days, once its address is typed, and says so by email once a day', async () => {
  const session = await signIn();
  const deletion = async (): Promise<unknown> => (await call('GET', 'account', undefined, session)).body['deletion'];
  expect(await call('POST', 'account/delete', { email: SAM })).toMatchObject({ status: 401 });
  for (const email of [undefined, '', 'kim@example.com']) expect(await call('POST', 'account/delete', { email }, session)).toMatchObject({ status: 400 });
  expect(await call('POST', 'account/delete', { email: SAM }, { ...session, origin: 'https://evil.example' })).toMatchObject({ status: 403 });
  expect(await deletion()).toBeNull();

  const due = Date.now() + DELETION_WAIT_MS;
  expect(await call('POST', 'account/delete', { email: ' Sam@Example.com', language: 'it' }, session)).toMatchObject({ status: 200, body: { due } });
  vi.setSystemTime(Date.now() + HOUR_MS);
  // Asked again, it does not start over.
  expect((await call('POST', 'account/delete', { email: SAM }, session)).body).toEqual({ due });
  expect(await deletion()).toBe(due);
  expect(deletions).toEqual([{ email: SAM, due, page: `${ORIGIN}/account`, language: 'it', reminder: false }]);

  expect((await call('POST', 'account/keep', {})).status).toBe(401);
  expect((await call('POST', 'account/keep', {}, session)).status).toBe(200);
  expect(await deletion()).toBeNull();
  await call('POST', 'account/delete', { email: SAM }, session);
  expect(deletions).toHaveLength(1);
  const { accounts } = database;
  expect(accounts.events({ since: 0 }).map((e) => e.action)).toEqual(['signIn', 'askDeletion', 'keepAccount', 'askDeletion']);
  expect(accounts.dueForDeletion(Date.now() + DELETION_WAIT_MS - 1)).toEqual([]);
  expect(accounts.dueForDeletion(Date.now() + DELETION_WAIT_MS)).toMatchObject([{ email: SAM }]);
});

it('has a campaign deleted after some days by its DM alone, who may keep it or have it go at once', async () => {
  const session = await signIn();
  const sam = database.accounts.invite(SAM);
  const kim = database.accounts.invite('kim@example.com');
  for (const [slug, maker] of [['mine', sam], ['hers', kim]] as const) database.addCampaign(slug, slug, new Date(), { account: maker.id, operation: slug });
  database.players.tie('hers', sam.id, { person: 'sam', name: 'Sam' });
  const post = async (path: string, body: unknown, headers: Record<string, string> = session): Promise<number> => (await call('POST', `campaigns/${path}`, body, headers)).status;
  const due = Date.now() + DELETION_WAIT_MS;

  expect(await post('delete', { campaign: 'mine' }, {})).toBe(401);
  // A player is not its DM.
  for (const path of ['delete', 'keep']) expect(await post(path, { campaign: 'hers' })).toBe(404);
  expect(await post('delete', { campaign: 'mine', now: true })).toBe(409);
  expect(await post('delete', { campaign: 'mine' })).toBe(200);
  vi.setSystemTime(Date.now() + HOUR_MS);
  expect(await post('delete', { campaign: 'mine' })).toBe(200);
  expect((await call('GET', 'account', undefined, session)).body['campaigns']).toMatchObject([{ slug: 'mine', deletion: due }]);
  expect([database.dueForDeletion(due - 1), database.dueForDeletion(due)]).toEqual([[], ['mine']]);
  expect(await post('keep', { campaign: 'mine' })).toBe(200);
  expect(database.deletionOf('mine')).toBeNull();

  await post('delete', { campaign: 'mine' });
  expect(deleteDue).not.toHaveBeenCalled();
  expect(await post('delete', { campaign: 'mine', now: true })).toBe(200);
  expect(deleteDue).toHaveBeenCalledTimes(1);
  expect(database.dueForDeletion(Date.now())).toEqual(['mine']);
  expect(database.accounts.events({ since: 0, campaign: 'mine' }).map((e) => e.action)).toEqual(['askCampaignDeletion', 'keepCampaign', 'askCampaignDeletion', 'askCampaignDeletion']);
});

describe('the limits on signing in', () => {
  const ask = (client: string, email = SAM): Promise<Answer> => call('POST', 'sign-in', { email }, { [CLIENT]: client });
  const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms);
  /** Asks and types a wrong code, as a stranger does. */
  async function wrong(client: string): Promise<number> {
    const { body } = await ask(client);
    return (await call('POST', 'sign-in/code', { request: body['request'], code: sent.at(-1)?.code === '000000' ? '1' : '000000' }, { [CLIENT]: client })).status;
  }

  it('let one client ask for one address some times an hour, and the others go on', async () => {
    for (let i = 0; i < ASKED_PER_HOUR; i++) expect((await ask('stranger')).status).toBe(200);
    expect(await ask('stranger')).toMatchObject({ status: 429, body: { error: 'tooMany' } });
    expect((await ask('owner')).status).toBe(200);
    expect(sent).toHaveLength(ASKED_PER_HOUR + 1);
    later(HOUR_MS);
    expect((await ask('stranger')).status).toBe(200);
  });

  it('count together the requests made at once', async () => {
    const answers = await Promise.all(Array.from({ length: ASKED_PER_HOUR + 3 }, () => ask('stranger')));
    expect(answers.filter((a) => a.status === 200)).toHaveLength(ASKED_PER_HOUR);
  });

  it('let all the clients together ask for one address more, not without end', async () => {
    for (let i = 0; i < ASKED_PER_HOUR_BY_ALL; i++) expect((await ask(`client ${i}`)).status).toBe(200);
    expect((await ask('another')).status).toBe(429);
    database.accounts.invite('kim@example.com');
    expect((await ask('another', 'kim@example.com')).status).toBe(200);
  });

  it('let one client ask for some emails a day, whatever the addresses', async () => {
    for (let i = 0; i < ASKED_PER_DAY; i++) expect((await ask('stranger', `nobody${i}@example.com`)).status).toBe(200);
    expect((await ask('stranger')).status).toBe(429);
    expect((await ask('owner')).status).toBe(200);
    later(24 * HOUR_MS);
    expect((await ask('stranger')).status).toBe(200);
  });

  it('let the service send some emails a day, counting only those that go out', async () => {
    for (let i = 0; i < EMAILS_PER_DAY; i++) {
      database.accounts.invite(`dm${i}@example.com`);
      expect((await ask(`nobody ${i}`, `nobody${i}@example.com`)).status).toBe(200);
      expect((await ask(`client ${i}`, `dm${i}@example.com`)).status).toBe(200);
    }
    expect(sent).toHaveLength(EMAILS_PER_DAY);
    // The same whether or not the address has an account.
    expect([(await ask('owner')).status, (await ask('owner', 'nobody@example.com')).status]).toEqual([429, 429]);
    later(24 * HOUR_MS);
    expect((await ask('owner')).status).toBe(200);
  });

  it('answer an address without an account in the same way', async () => {
    const statuses = async (email: string): Promise<number[]> => {
      const got: number[] = [];
      for (let i = 0; i <= ASKED_PER_HOUR; i++) got.push((await ask(`for ${email}`, email)).status);
      return got;
    };
    expect(await statuses('nobody@example.com')).toEqual(await statuses(SAM));
  });

  it('take ten wrong codes a day for an address, then only the link', async () => {
    for (let i = 0; i < WRONG_PER_DAY; i++) {
      if (i % 4 === 0) later(HOUR_MS);
      expect(await wrong('stranger')).toBe(401);
    }
    const { body } = await ask('owner');
    const { code, link } = sent.at(-1) as SignInMail;
    expect((await call('POST', 'sign-in/code', { request: body['request'], code })).status).toBe(401);
    expect((await call('POST', 'sign-in/link', { token: link.split('#t=')[1] })).status).toBe(200);
    later(24 * HOUR_MS);
    expect((await signIn()).cookie).not.toBe('');
  });

  it('let the clients an account never signed in from ask for one address some times a day, all together', async () => {
    const { cookie } = await signIn();
    expect(cookie).not.toBe('');
    for (let i = 1; i < ASKED_PER_DAY_BY_ALL; i++) {
      if (i % 10 === 0) later(HOUR_MS);
      expect((await ask(`client ${i}`)).status).toBe(200);
    }
    later(HOUR_MS);
    // A client that never signed in there still gets a few: its owner may be elsewhere.
    for (const client of ['another', 'one more']) {
      const answers: number[] = [];
      for (let i = 0; i <= ASKED_PER_DAY_PAST_ALL; i++) answers.push((await ask(client)).status);
      expect(answers).toEqual([...Array.from({ length: ASKED_PER_DAY_PAST_ALL }, () => 200), 429]);
    }
    expect((await ask('client 1')).status).toBe(200);
    expect((await ask('client 1')).status).toBe(429);
    // Where the owner signed in from before; and an address with no account answers as this one does to a stranger.
    expect((await ask('203.0.113.7')).status).toBe(200);
    later(24 * HOUR_MS);
    expect((await ask('another')).status).toBe(200);
  });

  it('do not let a stranger at one address keep the owner out', async () => {
    // For half a day the stranger asks and guesses all it may, and the owner still signs in every hour.
    for (let hour = 0; hour < 12; hour++) {
      for (let i = 0; i < ASKED_PER_HOUR + 1; i++) await wrong('stranger');
      expect((await ask('owner')).status, `hour ${hour}`).toBe(200);
      const link = sent.at(-1)?.link.split('#t=')[1];
      // This one comes after, and replaces the code just sent, not the link.
      await wrong('stranger');
      expect((await call('POST', 'sign-in/link', { token: link }, { [CLIENT]: 'owner' })).status, `hour ${hour}`).toBe(200);
      later(HOUR_MS);
    }
  });
});

it('says whose account a link opens, without using it', async () => {
  await call('POST', 'sign-in', { email: 'sam@example.com' });
  const token = sent[0]?.link.split('#t=')[1];
  for (let i = 0; i < 2; i++) expect(await call('POST', 'sign-in/link/whose', { token })).toMatchObject({ status: 200, body: { email: SAM } });
  expect((await call('POST', 'sign-in/link/whose', { token: 'x' })).status).toBe(401);
  expect((await call('POST', 'sign-in/link', { token })).status).toBe(200);
  expect((await call('POST', 'sign-in/link/whose', { token })).status).toBe(401);
  await call('POST', 'sign-in', { email: 'sam@example.com' });
  vi.setSystemTime(Date.now() + HOUR_MS);
  expect((await call('POST', 'sign-in/link/whose', { token: sent.at(-1)?.link.split('#t=')[1] })).status).toBe(401);
});

it('records wrong codes, and the limits a client met once an hour', async () => {
  const account = database.accounts.find(SAM)?.id ?? '';
  const { body } = await call('POST', 'sign-in', { email: SAM });
  await call('POST', 'sign-in/code', { request: body['request'], code: sent[0]?.code === '000000' ? '000001' : '000000' });
  expect(database.accounts.accessOf(account)).toMatchObject([{ action: 'wrongCode', session: null, client: '203.0.113.7' }]);
  tries = 0;
  const limits = (): number => {
    const beside = new DatabaseSync(join(dir, 'service.db'), { readOnly: true });
    const found = beside.prepare("SELECT client FROM access WHERE action = 'limit'").all().length;
    beside.close();
    return found;
  };
  for (let i = 0; i < 3; i++) expect((await call('POST', 'sign-in', { email: SAM })).status).toBe(429);
  expect(limits()).toBe(1);
  await call('POST', 'sign-in', { email: SAM }, { [CLIENT]: '203.0.113.8' });
  expect(limits()).toBe(2);
  vi.setSystemTime(Date.now() + HOUR_MS);
  await call('POST', 'sign-in', { email: SAM });
  expect(limits()).toBe(3);
});

it('lets an account change some things a minute, and always sign out or close a session', async () => {
  const [first, second, third] = [await signIn(), await signIn(), await signIn()];
  changes = 1;
  expect((await call('POST', 'account/keep', {}, first)).status).toBe(200);
  expect(await call('POST', 'account/keep', {}, first)).toMatchObject({ status: 429, body: { error: 'tooMany' } });
  expect((await call('POST', 'campaigns', { operation: OPERATION, name: 'One', dmName: 'Sam' }, first)).status).toBe(429);
  expect(create).not.toHaveBeenCalled();
  expect((await call('GET', 'account', undefined, first)).status).toBe(200);
  expect((await call('POST', 'sign-out', {}, second)).status).toBe(200);
  expect((await call('POST', 'sessions/close', { others: true }, first)).status).toBe(200);
  expect((await call('GET', 'account', undefined, third)).status).toBe(401);
});

it('says which campaigns cannot open for the others of their account, and why one is not made', async () => {
  const session = await signIn();
  const account = database.accounts.find(SAM)?.id ?? '';
  for (const slug of ['opens', 'waits']) database.addCampaign(slug, slug, new Date(), { account, operation: slug });
  const { campaigns } = (await call('GET', 'account', undefined, session)).body as { campaigns: { slug: string, crowdedOut: boolean }[] };
  expect(Object.fromEntries(campaigns.map((c) => [c.slug, c.crowdedOut]))).toEqual({ opens: false, waits: true });
  create.mockRejectedValue(new CampaignRefused('tooManyOpen'));
  expect(await call('POST', 'campaigns', { operation: OPERATION, name: 'One', dmName: 'Sam' }, session)).toMatchObject({ status: 503, body: { error: 'tooManyOpen' } });
});

it('records a campaign once, also when the same request comes again', async () => {
  const session = await signIn();
  const input = { operation: OPERATION, name: 'One', dmName: 'Sam' };
  await call('POST', 'campaigns', input, session);
  create.mockResolvedValue({ slug: 'made', again: true });
  expect(await call('POST', 'campaigns', input, session)).toMatchObject({ status: 200, body: { slug: 'made' } });
  expect(database.accounts.accessOf(database.accounts.find(SAM)?.id ?? '').filter((a) => a.action === 'createCampaign')).toHaveLength(1);
});
