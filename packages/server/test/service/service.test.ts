// Many campaigns behind one address, each in a process of its own, over real HTTP and WebSocket.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { fromBase64Url, newClientState, signingKeyFromSeed, TableClient, utf8Decode } from '@twentide/core';
import { bundle } from '../../scripts/bundle.ts';
import { socketConnection, systemClock, systemRandom, type JoinPayload } from '../../src/index.ts';
import { parseServiceKeys, Service, type CreatedCampaign, type ServiceOptions } from '../../src/service/index.ts';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'twentide-service-'));
const worker = join(root, 'worker.mjs');
const dir = join(root, 'data');
const options: ServiceOptions = {
  dir,
  keys: parseServiceKeys(randomBytes(32).toString('base64url')),
  packs: [at('../../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
  code: 'test',
  appDir: null,
  origin: 'https://play.example',
  worker,
  limits: { pingMs: 200, hangMs: 2000 },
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

async function dial(slug: string, headers: Record<string, string> = {}): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/c/${slug}/table`, { headers });
  await new Promise<void>((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
    socket.once('unexpected-response', (_request, response) => fail(new Error(`HTTP ${response.statusCode}`)));
  });
  return socket;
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

  it('opens nothing for an address that is not of a campaign, or for a page of another site', async () => {
    const before = service.running.size;
    for (const slug of ['x', '0'.repeat(32), '..', '%2e%2e', one.slug.toUpperCase().replace(/^\d*$/, 'A')]) await expect(dial(slug), slug).rejects.toThrow('HTTP 404');
    await expect(dial(one.slug, { origin: 'https://evil.example' })).rejects.toThrow('HTTP 403');
    expect(service.running.size).toBe(before);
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
    await start();
    // The invitation just given still holds.
    expect(await ask(two, await dial(two.slug))).toBe('waiting');
    expect([...service.running.keys()]).toEqual([two.slug]);
  });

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
    const run = async (slug: string[]): Promise<{ readonly child: ChildProcess, readonly slug: string, readonly pid: number }> => {
      const child = spawn(process.execPath, [script, data, key, options.packs[0] as string, worker, ...slug], { stdio: ['ignore', 'pipe', 'inherit'] });
      const line = await new Promise<string>((done, fail) => {
        child.stdout.once('data', (text: Buffer) => done(text.toString()));
        child.once('exit', () => fail(new Error('the service ended')));
      });
      return { child, ...(JSON.parse(line) as { slug: string, pid: number }) };
    };
    const first = await run([]);
    await kill(first.child);
    const second = await run([first.slug]);
    expect(second.pid).not.toBe(first.pid);
    expect(alive(first.pid)).toBe(false);
    await kill(second.child);
    for (let i = 0; i < 100 && alive(second.pid); i++) await new Promise((done) => setTimeout(done, 50));
    expect(alive(second.pid)).toBe(false);
  });
});
