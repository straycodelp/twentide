// Many campaigns behind one address, each in a process of its own, over real HTTP and WebSocket.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { fromBase64Url, newClientState, signingKeyFromSeed, TableClient, utf8Decode } from '@twentide/core';
import { bundle } from '../../scripts/bundle.ts';
import { socketConnection, systemClock, systemRandom, type JoinPayload } from '../../src/index.ts';
import { Operator, NO_LIMITS, parseServiceKeys, Service, ServiceDatabase, type Account, type CreatedCampaign, type DeletionMail, type ServiceOptions, type SignInSecrets } from '../../src/service/index.ts';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'twentide-service-'));
const worker = join(root, 'worker.mjs');
const dir = join(root, 'data');
const appDir = join(root, 'app');
const mails: SignInSecrets[] = [];
let mailWorks: boolean | null = null;
const WATCHER = randomBytes(32).toString('base64url');
const options: ServiceOptions = {
  dir,
  keys: parseServiceKeys(randomBytes(32).toString('base64url')),
  packs: [at('../../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
  code: 'test',
  appDir,
  origin: 'https://play.example',
  proxies: ['127.0.0.1'],
  worker,
  mailer: async (mail) => void mails.push(mail),
  mailWorks: () => mailWorks,
  healthSecret: WATCHER,
  limits: { pingMs: 200, hangMs: 2000, clientConnections: 3 },
};
const dirOf = (slug: string): string => join(dir, 'campaigns', slug);

let service: Service;
let port = 0;
let one: CreatedCampaign;
let two: CreatedCampaign;

async function start(): Promise<void> {
  service = Service.open(options);
  port = await service.listen('127.0.0.1', 0);
}

beforeAll(async () => {
  mkdirSync(dir);
  mkdirSync(join(appDir, 'assets'), { recursive: true });
  writeFileSync(join(appDir, 'index.html'), 'page');
  writeFileSync(join(appDir, 'assets', 'app-1a2b.js'), 'script');
  await bundle(at('../fixtures/worker-that-breaks.ts'), worker);
  await start();
  [one, two] = await Promise.all([service.create({ name: 'One', dmName: 'Sam' }), service.create({ name: 'Two', dmName: 'Kim' })]);
}, 60_000);

afterAll(async () => {
  await service.stop();
  rmSync(root, { recursive: true, force: true });
});

const payloadOf = ({ invitation }: CreatedCampaign): JoinPayload =>
  JSON.parse(utf8Decode(fromBase64Url(new URL(invitation).hash.slice('#j='.length)))) as JoinPayload;

async function dial(slug: string, headers: Record<string, string> = {}, on = port): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${on}/c/${slug}/table`, { headers });
  await new Promise<void>((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
    socket.once('unexpected-response', (_request, response) => fail(new Error(`HTTP ${response.statusCode}`)));
  });
  return socket;
}

/** What the service answers to whoever watches it. */
async function health(on: number, authorization = `Bearer ${WATCHER}`): Promise<unknown[]> {
  const response = await fetch(`http://127.0.0.1:${on}/health`, { headers: { authorization } });
  return [response.status, await response.json()];
}

const over = (socket: WebSocket): Promise<void> => new Promise((done) => socket.once('close', () => done()));

/** A new phone asks to join, over a connection of its own. */
async function ask(campaign: CreatedCampaign, socket: WebSocket): Promise<string> {
  const { table, secret, campaign: { id } } = payloadOf(campaign);
  const phone = new TableClient(newClientState(id, table), { key: signingKeyFromSeed(new Uint8Array(randomBytes(32))), random: systemRandom, clock: systemClock, secret, name: 'Phone' });
  const admission = await phone.connect(socketConnection(socket));
  await phone.close();
  return admission;
}

/** The time the campaign's process takes to answer on an open connection. */
async function answered(socket: WebSocket): Promise<number> {
  const from = performance.now();
  const pong = new Promise((done) => socket.once('pong', done));
  socket.ping();
  await pong;
  return performance.now() - from;
}

/** Tries until the campaign takes connections again. */
async function back(slug: string): Promise<WebSocket> {
  for (let i = 0; i < 100; i++) {
    try {
      return await dial(slug);
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw new Error('the campaign did not come back');
}

const kill = (child: ChildProcess): Promise<void> => new Promise((done) => {
  child.once('exit', () => done());
  child.kill('SIGKILL');
});
const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

describe('the service', () => {
  it('takes each phone to its own campaign, in a process of its own', async () => {
    expect(one.invitation).toMatch(`https://play.example/c/${one.slug}/#j=`);
    expect([payloadOf(one).campaign.name, payloadOf(two).campaign.name]).toEqual(['One', 'Two']);
    expect(await ask(one, await dial(one.slug))).toBe('waiting');
    expect(await ask(two, await dial(two.slug))).toBe('waiting');
    await expect(ask(one, await dial(two.slug))).rejects.toThrow();
    expect(new Set([...service.running.values(), process.pid]).size).toBe(3);
  });

  it('says to whoever watches it that its data can be read, and whether emails go out', async () => {
    expect(await health(port)).toEqual([200, { data: 'ok', mail: 'unknown', disk: expect.stringMatching(/^(ok|low)$/) as string }]);
    mailWorks = false;
    expect(await health(port)).toEqual([200, expect.objectContaining({ data: 'ok', mail: 'failing' })]);
    mailWorks = null;
  });

  it('says to anybody else only that it is there', async () => {
    for (const said of ['', 'Bearer', 'Bearer ', WATCHER, `Bearer ${WATCHER}x`, `Bearer ${WATCHER.slice(1)}`]) expect(await health(port, said), said).toEqual([200, { data: 'ok' }]);
    const small = join(root, 'no-secret');
    mkdirSync(small);
    const other = Service.open({ ...options, dir: small, healthSecret: null });
    try {
      const on = await other.listen('127.0.0.1', 0);
      for (const said of ['', 'Bearer ', 'Bearer null', 'Bearer undefined']) expect(await health(on, said), said).toEqual([200, { data: 'ok' }]);
    } finally {
      await other.stop();
    }
  });

  it.each([[0, 'ok'], [Number.MAX_SAFE_INTEGER, 'low']])('with %i MB wanted free says that the disk is %s, and goes on', async (diskFreeMb, disk) => {
    const small = join(root, `disk-${disk}`);
    mkdirSync(small);
    const other = Service.open({ ...options, dir: small, limits: { diskFreeMb } });
    try {
      expect(await health(await other.listen('127.0.0.1', 0))).toEqual([200, { data: 'ok', mail: 'unknown', disk }]);
    } finally {
      await other.stop();
    }
  });

  it('opens nothing for an address that is not of a campaign, or for a page of another site', async () => {
    const before = service.running.size;
    for (const slug of ['x', '0'.repeat(32), '..', '%2e%2e', one.slug.toUpperCase().replace(/^\d*$/, 'A')]) await expect(dial(slug), slug).rejects.toThrow('HTTP 404');
    await expect(dial(one.slug, { origin: 'https://evil.example' })).rejects.toThrow('HTTP 403');
    expect(service.running.size).toBe(before);
    (await dial(one.slug, { origin: 'https://play.example', host: 'inside:8788' })).close();
  });

  it('serves the app under the address of each campaign, and of no other', async () => {
    const get = async (path: string): Promise<[number, string]> => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' });
      return [response.status, response.headers.get('location') ?? (await response.text())];
    };
    expect(await get('/')).toEqual([302, '/campaigns']);
    expect(await get(`/c/${one.slug}/`)).toEqual([200, 'page']);
    expect(await get(`/c/${two.slug}/assets/app-1a2b.js`)).toEqual([200, 'script']);
    expect(await get(`/c/${one.slug}`)).toEqual([308, `/c/${one.slug}/`]);
    for (const path of ['/c', '/c/', `/c/${'0'.repeat(32)}/`, '/c/x/assets/app-1a2b.js']) expect((await get(path))[0], path).toBe(path === '/c' ? 200 : 404);
    expect(await get(`/c/${one.slug}/..%2f..%2fdata%2fservice.db`)).toEqual([200, 'page']);
  });

  it('limits the connections of each address the proxy names, and frees them when they close', async () => {
    const from = (address: string): Record<string, string> => ({ 'x-forwarded-for': `10.9.9.9, ${address}` });
    const open = [];
    for (let i = 0; i < 3; i++) open.push(await dial(two.slug, from('203.0.113.7')));
    await expect(dial(two.slug, from('203.0.113.7'))).rejects.toThrow('HTTP 429');
    (await dial(two.slug, from('203.0.113.8'))).close();
    const [first] = open as [WebSocket];
    first.close();
    await over(first);
    await vi.waitFor(async () => (await dial(two.slug, from('203.0.113.7'))).close());
    for (const socket of open) socket.close();
  });

  it('reads who connects in the header it is told alone', async () => {
    const elsewhere = join(root, 'behind-cloudflare');
    mkdirSync(elsewhere);
    const behind = Service.open({ ...options, dir: elsewhere, clientHeader: 'cf-connecting-ip', limits: { ...options.limits, signInsPerMinute: 1 } });
    try {
      const on = await behind.listen('127.0.0.1', 0);
      const attempt = async (address: string, forwarded: string): Promise<number> =>
        (await fetch(`http://127.0.0.1:${on}/api/sign-in/link`, { method: 'POST', headers: { origin: 'https://play.example', 'content-type': 'application/json', 'cf-connecting-ip': address, 'x-forwarded-for': forwarded }, body: '{"token":"x"}' })).status;
      expect(await attempt('203.0.113.7', '198.51.100.1')).toBe(401);
      expect(await attempt('203.0.113.7', '198.51.100.2')).toBe(429);
      expect(await attempt('203.0.113.8', '198.51.100.1')).toBe(401);
    } finally {
      await behind.stop();
    }
  });

  it('lets go of a connection it refused, also when the client keeps its side open', async () => {
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    let answer = '';
    socket.on('data', (part) => (answer += String(part)));
    socket.on('error', () => {});
    socket.write('GET /c/x/table HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    await vi.waitFor(() => expect(answer).toContain('404 Not Found'));
    // Written to until the other side is gone: a connection only half closed would take it all.
    await vi.waitFor(() => {
      if (!socket.destroyed) socket.write('x');
      expect(socket.destroyed).toBe(true);
    }, { timeout: 5000, interval: 100 });
  });

  it('limits the attempts to sign in of each address, whatever they are', async () => {
    const attempt = async (path: string, body: unknown, address: string): Promise<number> =>
      (await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', headers: { origin: 'https://play.example', 'content-type': 'application/json', 'x-forwarded-for': address }, body: JSON.stringify(body) })).status;
    const kinds: [string, unknown][] = [['sign-in', { email: 'nobody@example.com' }], ['sign-in/code', { request: 'x', code: '000000' }], ['sign-in/link', { token: 'x' }]];
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) statuses.push(await attempt(...(kinds[i % 3] as [string, unknown]), '203.0.113.20'));
    expect(statuses.filter((s) => s === 401)).toHaveLength(13);
    for (const kind of kinds) expect(await attempt(...kind, '203.0.113.20'), kind[0]).toBe(429);
    expect(await attempt('sign-in/link', { token: 'x' }, '203.0.113.21')).toBe(401);
  });

  it('keeps one table quick while another hangs, then opens the hung one again', async () => {
    const [stuck, calm] = [await dial(one.slug), await dial(two.slug)];
    const pid = service.running.get(one.slug);
    writeFileSync(join(dirOf(one.slug), 'hang'), '');
    const times: number[] = [];
    while (stuck.readyState === WebSocket.OPEN) {
      times.push(await answered(calm));
      await new Promise((done) => setTimeout(done, 20));
    }
    // The hang lasts two seconds: nobody else waits for it.
    expect(times.length).toBeGreaterThan(20);
    expect(Math.max(...times)).toBeLessThan(1000);
    calm.close();
    (await back(one.slug)).close();
    expect(service.running.get(one.slug)).not.toBe(pid);
  });

  it('loses only the campaign whose process dies', async () => {
    const [dying, other] = [await dial(one.slug), await dial(two.slug)];
    writeFileSync(join(dirOf(one.slug), 'die'), '');
    await over(dying);
    await answered(other);
    other.close();
    (await back(one.slug)).close();
  });

  it('gives its data to one service at a time, and finds every campaign again after a restart', async () => {
    const phone = await dial(two.slug);
    const left = over(phone);
    await service.stop();
    await left;
    expect(service.running.size).toBe(0);
    // What a service killed while it made a campaign leaves; a folder it did not mark is not its to take away.
    const [unmade, unknown] = ['1'.repeat(32), '2'.repeat(32)];
    for (const slug of [unmade, unknown]) mkdirSync(dirOf(slug));
    for (const slug of [unmade, two.slug]) writeFileSync(join(dirOf(slug), 'making'), '');
    await start();
    expect([unmade, unknown].map((slug) => existsSync(dirOf(slug)))).toEqual([false, true]);
    expect(existsSync(join(dirOf(two.slug), 'making'))).toBe(false);
    rmSync(dirOf(unknown), { recursive: true });
    // The invitation just given still holds.
    expect(await ask(two, await dial(two.slug))).toBe('waiting');
    expect([...service.running.keys()]).toEqual([two.slug]);
  });

  it('deletes an account whose time has come, or that the operator deletes, with its open campaigns, and leaves the others', async () => {
    const data = join(root, 'deleting');
    mkdirSync(data);
    const told: DeletionMail[] = [];
    const open = (): Service => Service.open({ ...options, dir: data, mailDeletion: async (mail) => void told.push(mail), limits: { ...options.limits, recheckMs: 50 } });
    let deleting = open();
    const beside = new ServiceDatabase(join(data, 'service.db'));
    const folder = (slug: string): string => join(data, 'campaigns', slug);
    const inFiles = (text: string): boolean => ['service.db', 'service.db-wal'].map((name) => join(data, name)).some((file) => existsSync(file) && readFileSync(file).includes(text));
    try {
      const { accounts } = beside;
      const [sam, kim, lee] = ['sam', 'kim', 'lee'].map((name) => accounts.invite(`${name}@example.com`)) as [Account, Account, Account];
      const on = await deleting.listen('127.0.0.1', 0);
      const make = (account: Account, operation = account.id): Promise<CreatedCampaign> => deleting.create({ name: 'Keep', dmName: 'DM' }, { account: account.id, operation });
      const [his, hers, theirs] = [await make(sam), await make(kim), await make(lee)];

      const [phone, other] = [await dial(his.slug, {}, on), await dial(theirs.slug, {}, on)];
      const left = over(phone);
      accounts.askDeletion(lee.id, Date.now() + 3_600_000, 'it');
      accounts.askDeletion(sam.id, Date.now(), 'en');
      await left;
      await vi.waitFor(() => expect(existsSync(folder(his.slug))).toBe(false), { timeout: 10_000 });
      await expect(dial(his.slug, {}, on)).rejects.toThrow('HTTP 404');
      expect(accounts.find('sam@example.com')).toBeNull();
      expect(accounts.events({ since: 0, action: 'deleteAccount' })).toMatchObject([{ email: null, detail: 'campaigns=1' }]);
      await vi.waitFor(() => expect(inFiles('sam@example.com')).toBe(false), { timeout: 10_000 });

      const old = await make(kim, 'old');
      beside.askDeletion(old.slug, Date.now());
      await vi.waitFor(() => expect(existsSync(folder(old.slug))).toBe(false), { timeout: 10_000 });
      expect([beside.hasCampaign(old.slug), beside.hasCampaign(hers.slug), beside.madeCount(kim.id)]).toEqual([false, true, 1]);
      expect(accounts.events({ since: 0, action: 'deleteCampaign' })).toMatchObject([{ email: 'kim@example.com', campaign: old.slug }]);

      const operator = new Operator({ database: beside, dir: data, plan: NO_LIMITS });
      expect(operator.remove('kim@example.com', [])).toContain(hers.slug);
      expect(() => operator.remove('kim@example.com', ['no'])).toThrow('yes');
      expect(() => operator.remove('nobody@example.com', ['yes'])).toThrow('no account');
      expect(accounts.find('kim@example.com')).not.toBeNull();
      operator.remove('kim@example.com', ['yes']);
      expect(inFiles('kim@example.com')).toBe(false);
      await vi.waitFor(() => expect(existsSync(folder(hers.slug))).toBe(false), { timeout: 10_000 });

      await answered(other);
      other.close();
      expect(told).toEqual([expect.objectContaining({ email: 'lee@example.com', page: 'https://play.example/account', language: 'it', reminder: true })]);
      await deleting.stop();
      // Deleted while the service does not run: its files go at the start.
      operator.remove('lee@example.com', ['yes']);
      expect(existsSync(folder(theirs.slug))).toBe(true);
      deleting = open();
      expect(existsSync(folder(theirs.slug))).toBe(false);
    } finally {
      beside.close();
      await deleting.stop();
    }
  }, 60_000);

  it('keeps nothing of a campaign that could not be made', async () => {
    const before = readdirSync(join(dir, 'campaigns'));
    await expect(service.create({ name: '', dmName: 'Sam' })).rejects.toMatchObject({ refusal: 'failing' });
    expect(readdirSync(join(dir, 'campaigns'))).toEqual(before);
  });

  it('leaves nothing behind when it is killed: its campaigns end by themselves, and the next service opens them', async () => {
    const script = join(root, 'killed.mjs');
    const data = join(root, 'killed');
    mkdirSync(data);
    await bundle(at('../fixtures/service-to-kill.ts'), script);
    const key = randomBytes(32).toString('base64url');
    const run = async (slug: string[]): Promise<{ readonly child: ChildProcess, readonly pid: number, readonly port: number } & CreatedCampaign> => {
      const child = spawn(process.execPath, [script, data, key, options.packs[0] as string, worker, ...slug], { stdio: ['ignore', 'pipe', 'inherit'] });
      const line = await new Promise<string>((done, fail) => {
        child.stdout.once('data', (text: Buffer) => done(text.toString()));
        child.once('exit', () => fail(new Error('the service ended')));
      });
      return { child, ...(JSON.parse(line) as { pid: number, port: number } & CreatedCampaign) };
    };
    const first = await run([]);
    await kill(first.child);
    const second = await run([first.slug]);
    expect(second.pid).not.toBe(first.pid);
    expect(alive(first.pid)).toBe(false);
    // Killed, not stopped: the link given still holds.
    expect(await ask(first, await dial(first.slug, {}, second.port))).toBe('waiting');
    await kill(second.child);
    for (let i = 0; i < 100 && alive(second.pid); i++) await new Promise((done) => setTimeout(done, 50));
    expect(alive(second.pid)).toBe(false);
  });
});
