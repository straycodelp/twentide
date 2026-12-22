// Signing in and the account over real HTTP; the campaigns are not opened.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Api, API_PATH } from '../../src/service/api.ts';
import { ServiceDatabase, SESSION_COOKIE, type SignInSecrets } from '../../src/service/index.ts';

const ORIGIN = 'https://play.example';
const OPERATION = 'A'.repeat(22);
let dir = '';
let database: ServiceDatabase;
let server: Server;
let sent: SignInSecrets[];
let tries: number;
const closed = vi.fn();
const create = vi.fn();

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'twentide-api-'));
  database = new ServiceDatabase(join(dir, 'service.db'));
  database.accounts.invite('sam@example.com');
  sent = [];
  tries = 1000;
  closed.mockReset();
  create.mockReset().mockResolvedValue({ slug: 'made' });
  const api = new Api({ database, origin: ORIGIN, mailer: async (mail) => void sent.push(mail), clientOf: () => '203.0.113.7', mayTry: () => tries-- > 0, create, closed });
  server = createServer((request, response) => void api.answer(request, response, (request.url ?? '').slice(API_PATH.length)));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});

afterEach(async () => {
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

async function signIn(): Promise<{ readonly cookie: string }> {
  const { body } = await call('POST', 'sign-in', { email: 'Sam@example.com' });
  const { cookie = '' } = await call('POST', 'sign-in/code', { request: body['request'], code: sent.at(-1)?.code });
  return { cookie: cookie.split(';')[0] ?? '' };
}

it('signs in with a code, says whose account it is, and signs out', async () => {
  const { body } = await call('POST', 'sign-in', { email: 'sam@example.com' });
  expect(sent[0]?.link).toMatch(/^https:\/\/play\.example\/sign-in#t=[\w-]{43}$/);
  expect(JSON.stringify(body)).not.toContain(sent[0]?.code);
  const entered = await call('POST', 'sign-in/code', { request: body['request'], code: sent[0]?.code });
  expect(entered.cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[\\w-]{43}; Path=/; Max-Age=\\d+; Secure; HttpOnly; SameSite=Strict$`));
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

it('answers an address without an account in the same way', async () => {
  const known = await call('POST', 'sign-in', { email: 'sam@example.com' });
  const unknown = await call('POST', 'sign-in', { email: 'kim@example.com' });
  expect([unknown.status, Object.keys(unknown.body)]).toEqual([known.status, Object.keys(known.body)]);
  expect(sent.map((m) => m.email)).toEqual(['sam@example.com']);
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
