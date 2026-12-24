// The program's table over real HTTP and WebSocket, with SQLite on disk and a reopening.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  commandKey,
  fromBase64Url,
  MemoryStorage,
  newClientState,
  packHashOfBytes,
  signingKeyFromSeed,
  TableClient,
  toBase64Url,
  utf8Decode,
  type ClientState,
  type Connection,
  type OutboxEntry,
} from '@twentide/core';
import { createCampaign, Host, joinUrl, Listener, openDm, prepareRestore, writeBackup, socketConnection, SqliteStorage, startCampaign, systemClock, systemRandom, unsealed, type JoinPayload, type KeySealer, type PackFile } from '../src/index.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as { id: string, visibility: string };
const packs: PackFile[] = [{ id: srd.id, visibility: srd.visibility, json: srd }];
const dir = mkdtempSync(join(tmpdir(), 'twentide-host-'));
const appDir = join(dir, 'app');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function dial(port: number, origin?: string): Promise<Connection> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/table`, origin ? { origin } : {});
  await new Promise<void>((done, fail) => {
    socket.once('open', () => done());
    socket.once('error', fail);
    socket.once('unexpected-response', (_request, response) => fail(new Error(`HTTP ${response.statusCode}`)));
  });
  return socketConnection(socket);
}

const outcome = async (client: TableClient, type: string, args: Record<string, unknown>): Promise<OutboxEntry> => {
  const k = commandKey(await client.submit(type, args));
  const find = () => client.state.outbox.find((e) => commandKey(e.command) === k);
  await until(() => find()?.result !== undefined || find()?.dropped !== undefined, type);
  return find() as OutboxEntry;
};

/** A sealer for tests: not secret, but the database never holds the plain seeds. */
const reversing: KeySealer = { kind: 'reversing', seal: async (b) => b.toReversed(), open: async (b) => b.toReversed() };

const open = (storage: SqliteStorage) =>
  Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer: unsealed, code: 'test' });

/** The host's table over HTTP, on a free port of this machine. */
const listen = (host: Host): Promise<Listener> =>
  Listener.open({ appDir, onConnection: (connection) => void host.gateway.accept(connection) }, '127.0.0.1', 0);

it('names a refused command only when it knows it: its type is what a device wrote', async () => {
  const storage = new SqliteStorage(join(dir, 'refused.db'));
  await createCampaign(storage, { name: 'Read only', random: systemRandom, now: new Date(), sealer: unsealed });
  const refused: string[] = [];
  const terms = { players: null, readOnly: 'lapsed' as const };
  const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer: unsealed, code: 'test', terms: () => terms, refused: (command) => void refused.push(command) });
  const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
  await until(() => dm.view !== null, 'the DM view');
  for (const type of ['renameCampaign', 'undo', 'x\n2027-01-01 signIn account=sam@example.com', 'toString']) await outcome(dm, type, {});
  expect(refused).toEqual(['renameCampaign', 'undo', 'unknown', 'unknown']);
  await dm.close();
  await host.stop();
  storage.close();
});

describe('the program on the LAN', () => {
  it('creates a campaign, admits a phone joining by QR over WebSocket, and picks up again after a restart', async () => {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(appDir, { recursive: true });
    writeFileSync(join(appDir, 'index.html'), '<!doctype html><title>Twentide</title>');
    const path = join(dir, 'campaign.db');
    const storage = new SqliteStorage(path);
    const record = await createCampaign(storage, { name: 'The Keep', random: systemRandom, now: new Date('2026-12-16T20:00:00Z'), sealer: unsealed });

    const host = await open(storage);
    const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
    await until(() => dm.view !== null, 'the DM view');
    const start = await startCampaign(dm, host, 'Sam');
    expect(start).not.toBeNull();
    await until(() => dm.state.outbox.every((e) => e.result), 'createCampaign');
    expect(dm.view?.kind === 'dm' && dm.view.state.campaign.name).toBe('The Keep');

    const listener = await listen(host);
    const url = joinUrl('http://127.0.0.1/', host.joinPayload());
    const payload = JSON.parse(utf8Decode(fromBase64Url(new URL(url).hash.slice('#j='.length)))) as JoinPayload;
    expect(payload).toMatchObject({ v: 1, campaign: { id: record.id, name: 'The Keep' } });

    const phoneKey = signingKeyFromSeed(new Uint8Array(32).fill(4));
    let saved: ClientState | null = null;
    const received = new MemoryStorage();
    const phone = new TableClient(newClientState(payload.campaign.id, payload.table), {
      key: phoneKey,
      random: systemRandom,
      clock: systemClock,
      secret: payload.secret,
      name: 'Phone',
      packs: received,
      save: async (state) => {
        saved = state;
      },
    });
    expect(await phone.connect(await dial(listener.port))).toBe('waiting');
    await until(() => host.gateway.waiting.length === 1, 'the request');
    expect(host.gateway.waiting[0]?.code).toBe(phone.code);
    const alice = toBase64Url(new Uint8Array(32).fill(14));
    expect((await outcome(dm, 'addMember', { person: alice, name: 'Alice' })).result?.status).toBe('accepted');
    expect((await outcome(dm, 'admitDevice', { device: toBase64Url(phoneKey.publicKey), person: alice })).result?.status).toBe('accepted');
    await until(() => phone.admission === 'member' && phone.view?.kind === 'player', 'the admission');

    // The phone receives the SRD pack the campaign pins, and checks it against its hash.
    const pinned = host.packs[srd.id] as string;
    expect(phone.view?.kind === 'player' && phone.view.campaign.packs).toEqual({ [srd.id]: pinned });
    let pack: Uint8Array | null = null;
    for (let i = 0; i < 400 && !pack; i++) {
      pack = await received.getPack(pinned);
      if (!pack) await new Promise((done) => setTimeout(done, 10));
    }
    expect(pack && packHashOfBytes(pack)).toBe(pinned);
    expect(phone.failedPacks).toEqual([]);

    await phone.close();
    await dm.close();
    await host.stop();
    await listener.close();
    storage.close();

    // The program starts again at once: same campaign, same epoch, same QR; the phone rejoins without waiting.
    const reopened = new SqliteStorage(path);
    const again = await open(reopened);
    const listenerAgain = await listen(again);
    expect(again.joinPayload().secret).toBe(payload.secret);
    const dmAgain = await openDm(again, { storage: reopened, clock: systemClock, random: systemRandom });
    await until(() => dmAgain.view !== null, 'the DM view after the restart');
    expect(await startCampaign(dmAgain, again, 'Sam')).toBeNull();
    const back = new TableClient(saved as unknown as ClientState, { key: phoneKey, random: systemRandom, clock: systemClock });
    expect(await back.connect(await dial(listenerAgain.port))).toBe('member');
    await until(() => back.view?.kind === 'player', 'the view after the restart');
    await back.close();
    await dmAgain.close();
    await again.stop();
    await listenerAgain.close();
    reopened.close();
  });

  it('a phone that saw more than a restored backup holds rejoins, takes the older state and keeps playing', { timeout: 30_000 }, async () => {
    const path = join(dir, 'rewound.db');
    const backup = join(dir, 'rewound.twentide-backup');
    const storage = new SqliteStorage(path);
    await createCampaign(storage, { name: 'Rewind', random: systemRandom, now: new Date(), sealer: unsealed });
    const host = await open(storage);
    const listener = await listen(host);
    const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
    await until(() => dm.view !== null, 'the DM view');
    await startCampaign(dm, host, 'Sam');
    await until(() => dm.state.outbox.every((e) => e.result), 'createCampaign');

    const phoneKey = signingKeyFromSeed(new Uint8Array(32).fill(5));
    let saved: ClientState | null = null;
    const phone = new TableClient(newClientState(host.record.id, host.joinPayload().table), {
      key: phoneKey,
      random: systemRandom,
      clock: systemClock,
      secret: host.joinPayload().secret,
      save: async (state) => {
        saved = state;
      },
    });
    await phone.connect(await dial(listener.port));
    // As the DM does: admit only a request that shows in the waiting list.
    await until(() => host.gateway.waiting.length === 1, 'the request');
    const alice = toBase64Url(new Uint8Array(32).fill(14));
    await outcome(dm, 'addMember', { person: alice, name: 'Alice' });
    await outcome(dm, 'admitDevice', { device: toBase64Url(phoneKey.publicKey), person: alice });
    await until(() => phone.view?.kind === 'player', 'the admission');
    writeBackup(storage, backup);

    // After the backup: the campaign is renamed, and the phone sends a command of its own.
    await outcome(dm, 'renameCampaign', { name: 'Later' });
    await until(() => phone.view?.kind === 'player' && phone.view.campaign.name === 'Later', 'the rename on the phone');
    await outcome(phone, 'setText', { character: 'chr_none', field: 'notes', value: 'x' });
    await phone.close();
    await dm.close();
    await host.stop();
    await listener.close();
    storage.close();

    (await prepareRestore(backup, path, null))();
    const reopened = new SqliteStorage(path);
    const again = await open(reopened);
    const listenerAgain = await listen(again);
    const back = new TableClient(saved as unknown as ClientState, { key: phoneKey, random: systemRandom, clock: systemClock });
    expect(await back.connect(await dial(listenerAgain.port))).toBe('member');
    await until(() => back.view?.kind === 'player' && back.view.campaign.name === 'Rewind', 'the older state');
    // A new command gets a number of its own and an outcome.
    expect((await outcome(back, 'setText', { character: 'chr_none', field: 'notes', value: 'y' })).result?.status).toBe('rejected');
    await back.close();
    await again.stop();
    await listenerAgain.close();
    reopened.close();
  });

  it('serves the app with its security headers, never a file outside it, and refuses a socket from another origin', async () => {
    const storage = new SqliteStorage(':memory:');
    await createCampaign(storage, { name: 'Web', random: systemRandom, now: new Date(), sealer: unsealed });
    const host = await open(storage);
    const listener = await listen(host);
    try {
      const page = await fetch(`http://127.0.0.1:${listener.port}/characters/1`);
      expect(page.status).toBe(200);
      expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(await page.text()).toContain('<title>Twentide</title>');
      writeFileSync(join(dir, 'secret.txt'), 'SECRET');
      for (const path of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/app/..%2f..%2fsecret.txt']) {
        const response = await fetch(`http://127.0.0.1:${listener.port}${path}`);
        expect(await response.text(), path).not.toContain('SECRET');
      }
      expect((await fetch(`http://127.0.0.1:${listener.port}/%00`)).status).toBe(400);
      expect((await fetch(`http://127.0.0.1:${listener.port}/`, { method: 'POST' })).status).toBe(405);
      await expect(dial(listener.port, 'http://evil.example')).rejects.toThrow('HTTP 403');
      const same = await dial(listener.port, `http://127.0.0.1:${listener.port}`);
      await same.close();
    } finally {
      await host.stop();
      await listener.close();
      storage.close();
    }
  });

  it('keeps its keys sealed: the database alone does not hold them, and another sealer does not open them', async () => {
    const path = join(dir, 'sealed.db');
    const storage = new SqliteStorage(path);
    const record = await createCampaign(storage, { name: 'Sealed', random: systemRandom, now: new Date(), sealer: reversing });
    const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer: reversing, code: 'test' });
    const seeds = [host.keys.authority.secretKey, host.keys.table.secretKey, host.keys.dm.secretKey].map((k) => toBase64Url(k));
    await host.stop();
    storage.close();
    const bytes = readFileSync(path).toString('latin1') + readFileSync(`${path}-wal`, { flag: 'a+' }).toString('latin1');
    for (const seed of seeds) expect(bytes).not.toContain(seed);
    expect(record.keys.sealer).toBe('reversing');

    const again = new SqliteStorage(path);
    await expect(Host.open({ storage: again, clock: systemClock, random: systemRandom, packs, sealer: unsealed, code: 'test' })).rejects.toThrow('sealed by "reversing"');
    again.close();
  });

  it('listens only on the address of the QR, and moves to another on the same port', async () => {
    const storage = new SqliteStorage(':memory:');
    await createCampaign(storage, { name: 'Moving', random: systemRandom, now: new Date(), sealer: unsealed });
    const host = await open(storage);
    const listener = await listen(host);
    const reach = async (address: string): Promise<boolean> =>
      fetch(`http://${address}:${listener.port}/`).then(() => true, () => false);
    try {
      expect(await reach('127.0.0.1')).toBe(true);
      expect(await reach('127.0.0.2')).toBe(false);
      const before = new WebSocket(`ws://127.0.0.1:${listener.port}/table`);
      await new Promise((done) => before.once('open', done));
      await listener.moveTo('127.0.0.2');
      expect(listener.address).toBe('127.0.0.2');
      expect(await reach('127.0.0.2')).toBe(true);
      expect(await reach('127.0.0.1')).toBe(false);
      // A connection made before the move stays open.
      expect(before.readyState).toBe(WebSocket.OPEN);
      before.close();
    } finally {
      await host.stop();
      await listener.close();
      storage.close();
    }
  });
});

describe('stopping the table', () => {
  it('does not wait for a phone that keeps its connection open and stays silent', async () => {
    const storage = new SqliteStorage(join(dir, 'stop.db'));
    await createCampaign(storage, { name: 'The Keep', random: systemRandom, now: new Date('2026-12-16T20:00:00Z'), sealer: unsealed });
    const host = await open(storage);
    const listener = await listen(host);
    const socket = new WebSocket(`ws://127.0.0.1:${listener.port}/table`);
    await new Promise<void>((done) => socket.once('open', () => done()));
    // A phone asleep or gone without a word: it never answers the close.
    socket.pause();
    const stopped = await Promise.race([host.stop().then(() => listener.close()).then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), 3000))]);
    socket.terminate();
    storage.close();
    expect(stopped).toBe(true);
  }, 20_000);
});
