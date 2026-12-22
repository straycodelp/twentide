// The DM's screens over the real service: two accounts, connections cut and processes killed under them.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { newId } from '@twentide/core';
import { bundle } from '../../server/scripts/bundle.ts';
import { DATABASE_FILE, parseServiceKeys, Service, ServiceDatabase, SESSION_COOKIE, type SignInSecrets } from '../../server/src/service/index.ts';
import { RemoteBridge, type RemoteSocket } from '../src/dm/remote-bridge.ts';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const ORIGIN = 'https://play.example';
const root = mkdtempSync(join(tmpdir(), 'twentide-remote-'));
const dir = join(root, 'data');
const mails: SignInSecrets[] = [];
let service: Service;
let port = 0;

interface Dm {
  readonly cookie: string
  readonly slug: string
}
let sam: Dm;
let kim: Dm;

async function post(path: string, body: unknown, cookie = '', headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) });
}

const account = (cookie: string): Promise<Response> => fetch(`http://127.0.0.1:${port}/api/account`, { headers: { cookie } });

async function signIn(email: string): Promise<string> {
  const { request } = (await (await post('sign-in', { email })).json()) as { request: string };
  const entered = await post('sign-in/code', { request, code: mails.findLast((m) => m.email === email)?.code });
  return entered.headers.get('set-cookie')?.split(';')[0] ?? '';
}

const newOperation = (): string => randomBytes(16).toString('base64url');

async function newDm(email: string): Promise<Dm> {
  const cookie = await signIn(email);
  const { slug } = (await (await post('campaigns', { operation: newOperation(), name: `Of ${email}`, dmName: 'Sam' }, cookie)).json()) as { slug: string };
  return { cookie, slug };
}

const dial = (slug: string, headers: Record<string, string>): WebSocket => new WebSocket(`ws://127.0.0.1:${port}/c/${slug}/dm`, { headers });

/** The status that refuses a connection, or 101. */
const statusOf = (slug: string, headers: Record<string, string>): Promise<number> =>
  new Promise((done) => {
    const socket = dial(slug, headers);
    socket.once('error', () => {});
    socket.once('unexpected-response', (_request, response) => done(response.statusCode ?? 0));
    socket.once('open', () => {
      socket.close();
      done(101);
    });
  });

const open: RemoteBridge[] = [];
/** The screens of a DM, and the connections they made. */
function screens({ slug, cookie }: Dm) {
  const sockets: WebSocket[] = [];
  const bridge = new RemoteBridge({
    connect: () => {
      const socket = dial(slug, { origin: ORIGIN, cookie });
      socket.on('error', () => {});
      sockets.push(socket);
      return socket as unknown as RemoteSocket;
    },
    signedIn: async () => (await account(cookie)).status !== 401,
    retryMs: 20,
  });
  open.push(bridge);
  return { bridge, sockets };
}

const online = (bridge: RemoteBridge): Promise<void> => vi.waitFor(() => expect(bridge.status).toBe('online'), { timeout: 20_000 });

/** Submits, and waits for what the table made of it, as the screens do. */
async function settled(bridge: RemoteBridge, type: string, args: Record<string, unknown>): Promise<string> {
  const key = await bridge.submit(type, args);
  return vi.waitFor(
    async () => {
      const item = (await bridge.snapshot()).outbox.find((i) => i.command === key);
      if (!item || item.status === 'sent') throw new Error(`"${type}" has no answer`);
      return item.status;
    },
    { timeout: 20_000, interval: 5 },
  );
}

async function newCharacter(bridge: RemoteBridge): Promise<string> {
  const id = newId('chr', new Uint8Array(randomBytes(16)));
  const abilities = { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 8 };
  expect(await settled(bridge, 'createCharacter', { id, name: 'Vex', species: 'srd52:species/human', background: 'srd52:background/sage', abilities, class: 'srd52:class/wizard', hp: 'average' })).toBe('accepted');
  return id;
}

beforeAll(async () => {
  mkdirSync(dir);
  const worker = join(root, 'worker.mjs');
  await bundle(at('../../server/test/fixtures/worker-with-files.ts'), worker);
  service = Service.open({
    dir,
    worker,
    keys: parseServiceKeys(randomBytes(32).toString('base64url')),
    packs: [at('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
    code: 'test',
    appDir: null,
    origin: ORIGIN,
    registration: 'open',
    mailer: async (mail) => void mails.push(mail),
    limits: { signInsPerMinute: 1000, clientPerMinute: 10_000, recheckMs: 100 },
  });
  port = await service.listen('127.0.0.1', 0);
  [sam, kim] = await Promise.all([newDm('sam@example.com'), newDm('kim@example.com')]);
}, 60_000);

afterAll(async () => {
  for (const bridge of open) bridge.stop();
  await service.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('the DM in a browser', () => {
  it('runs the campaign: commands, their outcome, the history', async () => {
    const { bridge } = screens(sam);
    await online(bridge);
    expect(await bridge.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'Of sam@example.com' }, joinUrls: [expect.stringContaining(`${ORIGIN}/c/${sam.slug}/#j=`)] });
    await newCharacter(bridge);
    expect((await bridge.history()).length).toBeGreaterThan(0);
    const { joinUrls: [before] } = await bridge.snapshot();
    await bridge.newInvitation();
    await vi.waitFor(async () => expect((await bridge.snapshot()).joinUrls[0]).not.toBe(before));
    await expect(bridge.submit('setPacks', {})).rejects.toThrow('campaign settings');
    bridge.stop();
  });

  it('is nobody else: not another account, not another site, not who signed out', async () => {
    const mine = { origin: ORIGIN, cookie: sam.cookie };
    expect(await statusOf(sam.slug, mine)).toBe(101);
    expect(await statusOf(kim.slug, mine)).toBe(404);
    expect(await statusOf(sam.slug, { ...mine, cookie: kim.cookie })).toBe(404);
    expect(await statusOf('0'.repeat(32), mine)).toBe(404);
    expect(await statusOf(sam.slug, { origin: ORIGIN })).toBe(401);
    expect(await statusOf(sam.slug, { origin: ORIGIN, cookie: `${SESSION_COOKIE}=${'A'.repeat(43)}` })).toBe(401);
    expect(await statusOf(sam.slug, { origin: 'https://evil.example', cookie: sam.cookie })).toBe(403);
    expect(await statusOf(sam.slug, { cookie: sam.cookie })).toBe(403);
    const { campaigns, sessions } = (await (await account(kim.cookie)).json()) as { campaigns: { slug: string }[], sessions: { id: string }[] };
    expect(campaigns.map((c) => c.slug)).toEqual([kim.slug]);
    expect((await post('sessions/close', { session: sessions[0]?.id }, sam.cookie)).status).toBe(404);
  });

  it('makes one campaign however many times the same request comes', async () => {
    const input = { operation: newOperation(), name: 'Twice', dmName: 'Sam' };
    const slugs = await Promise.all([1, 2].map(async () => ((await (await post('campaigns', input, sam.cookie)).json()) as { slug: string }).slug));
    slugs.push(((await (await post('campaigns', input, sam.cookie)).json()) as { slug: string }).slug);
    expect(new Set(slugs).size).toBe(1);
    // The same id from another account is another request.
    const { slug } = (await (await post('campaigns', input, kim.cookie)).json()) as { slug: string };
    expect(slug).not.toBe(slugs[0]);
  });

  it('counts a command once when the connection is cut or the process killed under it', async () => {
    const { bridge, sockets } = screens(sam);
    await online(bridge);
    const character = await newCharacter(bridge);
    const coins = async (): Promise<number> => {
      const { view } = await bridge.snapshot();
      return (view?.kind === 'dm' && view.state.characters[character]?.coins.gp) || 0;
    };
    const before = await coins();
    const given = 16;
    for (let i = 0; i < given; i++) {
      await online(bridge);
      const giving = settled(bridge, 'gainCoins', { character, coins: { gp: 1 } });
      await new Promise((done) => setTimeout(done, i % 4));
      if (i % 2 === 0) sockets.at(-1)?.terminate();
      else process.kill(service.running.get(sam.slug) as number, 'SIGKILL');
      expect(await giving).toBe('accepted');
    }
    await online(bridge);
    expect(await coins()).toBe(before + given);
    bridge.stop();
  }, 90_000);

  it('answers a command asked again with what it did, and refuses its id for another', async () => {
    const { bridge } = screens(sam);
    await online(bridge);
    const { campaign, view } = await bridge.snapshot();
    bridge.stop();
    const id = newOperation();
    const ask = (args: unknown): Promise<unknown> =>
      new Promise((done) => {
        const socket = dial(sam.slug, { origin: ORIGIN, cookie: sam.cookie });
        socket.once('open', () => socket.send(JSON.stringify({ id, call: 'submit', args })));
        socket.on('message', (data) => {
          const message = JSON.parse(String(data)) as { t: string, id?: string };
          if (message.id !== id) return;
          socket.close();
          done(message);
        });
      });
    const command = ['renameCampaign', { name: 'New name' }, campaign?.id, view?.at];
    const first = await ask(command);
    expect(first).toMatchObject({ t: 'answer' });
    expect(await ask(command)).toEqual(first);
    expect(await ask(['renameCampaign', { name: 'Another' }, campaign?.id, view?.at])).toMatchObject({ t: 'failed' });
    expect(await ask(['renameCampaign', { name: 'New name' }, 'another', view?.at])).toMatchObject({ t: 'failed', error: 'the campaign was replaced' });
  });

  it('is cut off at once when the session is closed, and told why', async () => {
    const other = await signIn('sam@example.com');
    const { bridge } = screens({ ...sam, cookie: other });
    await online(bridge);
    await post('sessions/close', { others: true }, sam.cookie);
    await vi.waitFor(() => expect(bridge.status).toBe('signedOut'));
    await expect(bridge.history()).rejects.toThrow('cannot be reached');
    expect((await account(sam.cookie)).status).toBe(200);
  });

  it('is cut off soon when another process closes the session, and the record says who was there', async () => {
    const { bridge } = screens({ ...sam, cookie: await signIn('sam@example.com') });
    await online(bridge);
    const beside = new ServiceDatabase(join(dir, DATABASE_FILE));
    const { id } = beside.accounts.invite('sam@example.com');
    const { session = '' } = beside.accounts.accessOf(id).find((a) => a.action === 'openCampaign') ?? {};
    beside.accounts.closeSession(id, session);
    await vi.waitFor(() => expect(bridge.status).toBe('signedOut'));
    expect(beside.accounts.accessOf(id)[0]).toMatchObject({ action: 'leaveCampaign', session, campaign: sam.slug });
    beside.close();
  });

  it('restores a campaign that does not open, which takes no player meanwhile', async () => {
    const { bridge } = screens(kim);
    await online(bridge);
    const folder = join(dir, 'campaigns', kim.slug);
    await newCharacter(bridge);
    expect(await bridge.backupNow()).toBe(true);
    bridge.stop();
    process.kill(service.running.get(kim.slug) as number, 'SIGKILL');
    await vi.waitFor(() => expect(service.running.has(kim.slug)).toBe(false));
    for (const end of ['-wal', '-shm']) rmSync(join(folder, `campaign.db${end}`), { force: true });
    writeFileSync(join(folder, 'campaign.db'), 'not a database');
    const player = (): Promise<number> =>
      new Promise((done) => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}/c/${kim.slug}/table`);
        socket.once('error', () => done(503));
        socket.once('open', () => {
          socket.close();
          done(101);
        });
      });
    expect(await player()).toBe(503);
    const again = screens(kim).bridge;
    await online(again);
    expect(await again.snapshot()).toMatchObject({ phase: 'damaged', view: null });
    expect(await player()).toBe(503);
    expect(await again.pickBackup()).toMatchObject({ name: 'Of kim@example.com', newKeys: false });
    await again.restoreBackup();
    await vi.waitFor(async () => expect((await again.snapshot()).phase).toBe('open'));
    await vi.waitFor(async () => {
      const { view } = await again.snapshot();
      expect(view?.kind === 'dm' && Object.keys(view.state.characters)).toHaveLength(1);
    });
    expect(await player()).toBe(101);
  });
});
