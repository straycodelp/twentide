// Packs and backups sent to a campaign on a server and taken from it.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BACKUP_FILE_MAX, PACK_FILE_MAX } from '@twentide/server/bridge';
import { DATABASE_FILE, ServiceDatabase } from '../../server/src/service/index.ts';
import { newCharacter, newOperation, online, ORIGIN, TestService, type Device, type Dm } from './service-dm.ts';

const bytes = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const pack = bytes({
  kind: 'pack', format: 1, id: 'table', version: '1.0.0', title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['it'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: { 'table:species/mothfolk': { kind: 'species', text: { it: { name: 'Falene' } }, data: {} } },
});

let running: TestService;
let sam: Dm;
let kim: Dm;

beforeAll(async () => {
  running = await TestService.start();
  [sam, kim] = await Promise.all([running.newDm('sam@example.com'), running.newDm('kim@example.com')]);
}, 60_000);
afterAll(() => running.stop());

const namesOf = async (cookie: string): Promise<string[]> => ((await (await running.account(cookie)).json()) as { campaigns: { name: string }[] }).campaigns.map((c) => c.name);
const actionsOf = (email: string): string[] => {
  const beside = new ServiceDatabase(join(running.dir, DATABASE_FILE));
  try {
    return beside.accounts.accessOf(beside.accounts.invite(email).id)
      .map((a) => a.action)
      // Written by the service, at a moment of its own.
      .filter((action) => action !== 'usage');
  } finally {
    beside.close();
  }
};
const transfersOf = ({ slug }: Dm): string[] => {
  const folder = join(running.dir, 'campaigns', slug, 'transfers');
  return existsSync(folder) ? readdirSync(folder) : [];
};

/** The backup with what `change` does to its database. */
function altered(backup: Uint8Array, change: (db: DatabaseSync) => void): Uint8Array {
  const path = join(running.dir, `${randomBytes(4).toString('hex')}.altered`);
  writeFileSync(path, backup);
  const db = new DatabaseSync(path);
  try {
    change(db);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
  const content = new Uint8Array(readFileSync(path));
  rmSync(path);
  return content;
}

describe('the files of a campaign', () => {
  it('add a pack and take it out, which the record of access says', async () => {
    const { bridge } = running.screens(sam, { pack });
    await online(bridge);
    const picked = await bridge.pickPack();
    expect(picked).toMatchObject({ problem: null, version: '1.0.0', entries: 1, replaces: null });
    expect(transfersOf(sam)).toEqual([]);
    await bridge.addPack(picked?.problem === null ? picked.id : '');
    await vi.waitFor(async () => expect((await bridge.snapshot()).packs.map((p) => p.id)).toContain('table'));
    expect(await bridge.pickPack()).toMatchObject({ problem: 'same' });
    await bridge.removePack('table');
    await vi.waitFor(() => expect(actionsOf('sam@example.com')).toEqual(expect.arrayContaining(['addPack', 'removePack'])));
    bridge.stop();
  });

  it('take a backup to another campaign, whose name follows it', async () => {
    const device: Device = {};
    const from = running.screens(sam, device).bridge;
    await online(from);
    await newCharacter(from);
    await from.backupNow();
    // The server lets go of the file once it is sent, which is after the browser has it.
    await vi.waitFor(() => expect(transfersOf(sam)).toEqual([]));
    const { bridge } = running.screens(kim, device);
    await online(bridge);
    const picked = await bridge.pickBackup();
    expect(picked).toMatchObject({ name: 'Of sam@example.com', newKeys: true });
    // What was tried in the check does not stay.
    expect(transfersOf(kim)).toHaveLength(1);
    expect(readdirSync(join(running.dir, 'campaigns', kim.slug, 'transfers', transfersOf(kim)[0] ?? ''))).toEqual(['file']);
    expect(await namesOf(kim.cookie)).toEqual(['Of kim@example.com']);
    await bridge.restoreBackup(picked?.id ?? '');
    await vi.waitFor(async () => {
      const { view, phase } = await bridge.snapshot();
      expect([phase, view?.kind === 'dm' && Object.keys(view.state.characters).length]).toEqual(['open', 1]);
    });
    await vi.waitFor(async () => expect(await namesOf(kim.cookie)).toEqual(['Of sam@example.com']));
    expect(transfersOf(kim)).toEqual([]);
    expect(actionsOf('kim@example.com')).toContain('restoreBackup');
    expect(actionsOf('sam@example.com')).toContain('downloadBackup');
    await expect(bridge.restoreBackup('x')).rejects.toThrow('no backup was picked');
    expect(actionsOf('kim@example.com').filter((a) => a === 'restoreBackup')).toHaveLength(1);
    for (const each of [from, bridge]) each.stop();
  });

  it('are for the campaign’s DM alone, from a page of the service', async () => {
    const statuses = async (dm: Dm, headers: Record<string, string> = {}): Promise<number[]> =>
      Promise.all([running.file(dm, 'pack', pack, headers), running.file(dm, 'backup', pack, headers)].map(async (r) => (await r).status));
    expect(await statuses({ ...sam, cookie: kim.cookie })).toEqual([404, 404]);
    expect((await running.file({ ...sam, cookie: kim.cookie }, 'backup')).status).toBe(404);
    expect(await statuses({ ...sam, cookie: '' })).toEqual([401, 401]);
    expect((await running.file({ ...sam, cookie: '' }, 'backup')).status).toBe(401);
    expect(await statuses(sam, { origin: 'https://evil.example' })).toEqual([403, 403]);
    expect((await running.file(sam, 'pack')).status).toBe(405);
  });

  it('are refused by their size before they come', async () => {
    const declare = (kind: string, headers: Record<string, string | number>): Promise<number> =>
      new Promise((done, fail) => {
        const request = httpRequest({ host: '127.0.0.1', port: running.port, method: 'POST', path: `/c/${sam.slug}/dm/${kind}`, headers: { origin: ORIGIN, cookie: sam.cookie, ...headers } }, (response) => {
          done(response.statusCode ?? 0);
          request.destroy();
        });
        request.once('error', fail);
        request.write('x');
      });
    expect(await declare('pack', { 'content-length': PACK_FILE_MAX + 1 })).toBe(413);
    expect(await declare('backup', { 'content-length': BACKUP_FILE_MAX + 1 })).toBe(413);
    expect(await declare('backup', { 'transfer-encoding': 'chunked' })).toBe(411);
  });

  it('come one at a time for each account', async () => {
    const statuses = (await Promise.all([1, 2, 3].map(() => running.file(sam, 'pack', pack)))).map((r) => r.status);
    expect(statuses.toSorted()).toEqual([200, 429, 429]);
    expect((await running.file(sam, 'pack', pack)).status).toBe(200);
  });

  it('are given up when who sent them leaves', async () => {
    const leaving = new AbortController();
    const sent = running.file(sam, 'pack', pack, {}, leaving.signal);
    setTimeout(() => leaving.abort(), 100);
    await expect(sent).rejects.toThrow();
    // The check starts a process, which takes its time while other tests run.
    await vi.waitFor(async () => expect((await running.file(sam, 'pack', pack)).status).toBe(200), { timeout: 15_000 });
    await vi.waitFor(() => expect(transfersOf(sam)).toEqual([]));
  });

  it('replace nothing when they are not a backup that opens, and name no path of the server', async () => {
    const backup = new Uint8Array(await (await running.file(sam, 'backup')).arrayBuffer());
    const wrong = {
      text: new TextEncoder().encode('not a database'),
      trigger: altered(backup, (db) => db.exec("CREATE TRIGGER t AFTER INSERT ON kv BEGIN DELETE FROM facts; END")),
      index: altered(backup, (db) => db.exec('CREATE INDEX i ON facts (abs(seq))')),
      log: altered(backup, (db) => db.exec(`UPDATE facts SET body = '{"sv":1,"time":1}' WHERE id = 1; DELETE FROM snapshot`)),
    };
    const pid = running.service.running.get(sam.slug);
    for (const [name, content] of Object.entries(wrong)) {
      const response = await running.file(sam, 'backup', content);
      const answer = await response.text();
      expect([response.status, answer], name).toEqual([422, expect.stringContaining('notBackup')]);
      expect(answer, name).not.toMatch(/transfers|twentide-remote/);
    }
    expect(transfersOf(sam)).toEqual([]);
    expect(running.service.running.get(sam.slug)).toBe(pid);
  });
});

describe('a campaign made from a backup', () => {
  const importsOf = (): string[] => {
    const folder = join(running.dir, 'imports');
    return existsSync(folder) ? readdirSync(folder) : [];
  };
  const slugs = (): string[] => readdirSync(join(running.dir, 'campaigns')).toSorted();
  const send = (cookie: string, body: Uint8Array, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`http://127.0.0.1:${running.port}/api/campaigns/backup`, { method: 'POST', headers: { origin: ORIGIN, cookie, ...headers }, body: new Uint8Array(body) });
  const make = (cookie: string, backup: string, operation = newOperation()): Promise<Response> => running.post('campaigns/import', { operation, backup }, cookie);
  let backup: Uint8Array;

  beforeAll(async () => {
    const device: Device = {};
    const { bridge } = running.screens(sam, device);
    await online(bridge);
    await newCharacter(bridge);
    await bridge.backupNow();
    bridge.stop();
    backup = device.backup ?? new Uint8Array();
  });

  it('has its name and characters, is made once for each request, and leaves no file', async () => {
    const cookie = await running.signIn('lee@example.com');
    const before = slugs();
    const sent = await send(cookie, backup);
    expect(sent.status).toBe(200);
    const { id, name, lastChange } = (await sent.json()) as { id: string, name: string, lastChange: string };
    expect([name, Date.parse(lastChange) > 0]).toEqual(['Of sam@example.com', true]);
    // Nothing exists until the DM confirms.
    expect([slugs(), await namesOf(cookie)]).toEqual([before, []]);
    const operation = newOperation();
    const [one, two] = await Promise.all([make(cookie, id, operation), make(cookie, id, operation)]);
    const { slug } = (await one.json()) as { slug: string };
    expect(await two.json()).toEqual({ slug });
    expect(await (await make(cookie, id, operation)).json()).toEqual({ slug });
    expect(await namesOf(cookie)).toEqual(['Of sam@example.com']);
    expect(importsOf()).toEqual([]);
    const { bridge } = running.screens({ cookie, slug });
    await online(bridge);
    const { view } = await bridge.snapshot();
    expect(view?.kind === 'dm' && Object.values(view.state.characters).map((c) => c.name)).toContain('Vex');
    bridge.stop();
    expect(actionsOf('lee@example.com')).toContain('importCampaign');
    // Used up: another request finds nothing.
    expect((await make(cookie, id)).status).toBe(409);
  });

  it('is not made from what does not open, of another account, or past the limit', async () => {
    const cookie = await running.signIn('max@example.com');
    const before = slugs();
    const wrong = await send(cookie, new TextEncoder().encode('not a database'));
    expect([wrong.status, await wrong.json()]).toEqual([422, { error: 'notBackup', detail: expect.not.stringMatching(/imports|twentide-remote/) }]);
    expect((await send('', backup)).status).toBe(401);
    expect((await send(cookie, backup, { origin: 'https://evil.example' })).status).toBe(403);
    const { id } = (await (await send(cookie, backup)).json()) as { id: string };
    expect((await make(sam.cookie, id)).status).toBe(409);
    // A second one sent takes the place of the first.
    const { id: second } = (await (await send(cookie, backup)).json()) as { id: string };
    expect(importsOf()).toEqual([second]);
    expect((await make(cookie, id)).status).toBe(409);
    expect(slugs()).toEqual(before);
    for (const name of ['a', 'b', 'c']) expect((await running.post('campaigns', { operation: newOperation(), name, dmName: 'Max' }, cookie)).status).toBe(200);
    expect((await make(cookie, second)).status).toBe(403);
    expect(await (await send(cookie, backup)).json()).toEqual({ error: 'campaigns' });
  });

  it('leaves nothing when it cannot be made, and the file is there to try again', async () => {
    const cookie = await running.signIn('noa@example.com');
    const { id } = (await (await send(cookie, backup)).json()) as { id: string };
    const before = slugs();
    const path = join(running.dir, 'imports', id, 'file');
    const whole = readFileSync(path);
    writeFileSync(path, 'broken');
    expect((await make(cookie, id)).status).toBe(503);
    expect([slugs(), await namesOf(cookie)]).toEqual([before, []]);
    writeFileSync(path, whole);
    expect((await make(cookie, id)).status).toBe(200);
    expect(await namesOf(cookie)).toEqual(['Of sam@example.com']);
  });
});

describe('a file that asks for too much', () => {
  it.each([['time', { checkMs: 1 }], ['memory', { checkMemoryMb: 12 }]])('of %s ends its check alone', async (_what, limits) => {
    const strict = await TestService.start(limits);
    try {
      const dm = await strict.newDm('sam@example.com');
      const { bridge } = strict.screens(dm);
      await online(bridge);
      const pid = strict.service.running.get(dm.slug);
      const backup = new Uint8Array(await (await strict.file(dm, 'backup')).arrayBuffer());
      expect(await (await strict.file(dm, 'pack', pack)).json()).toEqual({ problem: 'tooHeavy', detail: '' });
      const refused = await strict.file(dm, 'backup', backup);
      expect([refused.status, await refused.json()]).toEqual([422, { error: 'tooHeavy' }]);
      expect([bridge.status, strict.service.running.get(dm.slug)]).toEqual(['online', pid]);
    } finally {
      await strict.stop();
    }
  }, 60_000);
});
