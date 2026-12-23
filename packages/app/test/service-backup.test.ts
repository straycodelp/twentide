// The backup of a whole service, made while it runs and put on an empty machine: who plays notices nothing.
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { newClientState, signingKeyFromSeed, TableClient, toBase64Url } from '@twentide/core';
import { Encrypter } from 'age-encryption';
import { packTar } from 'modern-tar';
import { socketConnection, systemClock, systemRandom } from '../../server/src/index.ts';
import { DATABASE_FILE, makeBackupKey, restoreService, ServiceDatabase, writeServiceBackup } from '../../server/src/service/index.ts';
import { parseHash } from '../src/player/join.ts';
import { newCharacter, online, ORIGIN, settled, TestService, type Dm } from './service-dm.ts';

const ALICE = toBase64Url(new Uint8Array(randomBytes(16)));
const root = mkdtempSync(join(tmpdir(), 'twentide-backup-'));
const file = join(root, 'service.age');
let running: TestService;
let sam: Dm;
let phone: TableClient;
let hero = '';
let pair: Awaited<ReturnType<typeof makeBackupKey>>;

async function connect(client: TableClient, on: TestService): Promise<void> {
  const socket = new WebSocket(`ws://127.0.0.1:${on.port}/c/${sam.slug}/table`, { headers: { origin: ORIGIN } });
  await new Promise((done, fail) => socket.once('open', done).once('error', fail));
  await client.connect(socketConnection(socket));
}

async function backUp(to = file): Promise<Awaited<ReturnType<typeof writeServiceBackup>>> {
  const out = createWriteStream(to);
  try {
    return await writeServiceBackup({ dir: running.dir, keys: running.keys, to: pair.publicKey, code: 'test' }, out);
  } finally {
    out.end();
    await finished(out);
  }
}

let places = 0;
const emptyPlace = (): { dir: string, keyFile: string } => ({ dir: join(root, `place-${++places}`), keyFile: join(root, `keys-${places}`) });

beforeAll(async () => {
  pair = await makeBackupKey();
  running = await TestService.start();
  sam = await running.newDm('sam@example.com');
  const { bridge } = running.screens(sam);
  await online(bridge);
  hero = await newCharacter(bridge);
  await settled(bridge, 'addMember', { person: ALICE, name: 'Alice' });
  await settled(bridge, 'assignCharacter', { character: hero, person: ALICE });
  const parsed = parseHash(new URL((await bridge.snapshot()).joinUrls[0] ?? '').hash);
  if (parsed.kind !== 'ok') throw new Error('not an invitation');
  const { table, secret, campaign } = parsed.invitation;
  phone = new TableClient(newClientState(campaign.id, table), { key: signingKeyFromSeed(new Uint8Array(randomBytes(32))), random: systemRandom, clock: systemClock, secret, name: 'Phone' });
  await connect(phone, running);
  const [request] = await vi.waitFor(async () => {
    const { waiting } = await bridge.snapshot();
    expect(waiting).toHaveLength(1);
    return waiting;
  });
  await settled(bridge, 'admitDevice', { device: request?.key, person: ALICE });
  await backUp();
  await phone.close();
}, 60_000);

afterAll(async () => {
  await running.stop();
  rmSync(root, { recursive: true, force: true });
});

it('brings the service back on an empty machine: the phone plays on, and the DM signs in again', async () => {
  const again = await TestService.start({}, {}, async (dir) => {
    const keyFile = join(root, 'keys-of-the-new-machine');
    expect(await restoreService({ dir, keyFile, privateKey: pair.privateKey }, createReadStream(file))).toMatchObject({ campaigns: 1, damaged: [] });
    expect(readdirSync(dir).toSorted()).toEqual(['campaigns', DATABASE_FILE]);
    return readFileSync(keyFile, 'utf8');
  });
  try {
    await connect(phone, again);
    await vi.waitFor(() => expect(phone.view?.kind === 'player' && phone.view.me.characters).toEqual([hero]));
    expect(phone.admission).toBe('member');
    expect((await again.account(sam.cookie)).status).toBe(401);
    const cookie = await again.signIn('sam@example.com');
    const { bridge } = again.screens({ slug: sam.slug, cookie });
    await online(bridge);
    expect((await bridge.snapshot()).waiting).toEqual([]);
  } finally {
    await phone.close();
    await again.stop();
  }
});

it('leaves nothing beside the running service, and writes nothing readable', async () => {
  expect(existsSync(join(running.dir, 'backup'))).toBe(false);
  const text = readFileSync(file, 'latin1');
  for (const word of ['SQLite', 'sam@example.com', running.keys]) expect(text).not.toContain(word);
});

it('restores only where there is nothing, with the right key, and all of the archive', async () => {
  const other = await makeBackupKey();
  const place = emptyPlace();
  await expect(restoreService({ ...place, privateKey: other.privateKey }, createReadStream(file))).rejects.toThrow('does not open');
  await expect(restoreService({ ...place, privateKey: 'x' }, createReadStream(file))).rejects.toThrow('private key');
  const cut = join(root, 'cut.age');
  writeFileSync(cut, readFileSync(file));
  truncateSync(cut, readFileSync(file).length - 100);
  await expect(restoreService({ ...place, privateKey: pair.privateKey }, createReadStream(cut))).rejects.toThrow('does not open');
  expect(readdirSync(place.dir)).toEqual([]);
  expect(existsSync(place.keyFile)).toBe(false);
  await expect(restoreService({ dir: running.dir, keyFile: place.keyFile, privateKey: pair.privateKey }, createReadStream(file))).rejects.toThrow('not empty');
  writeFileSync(place.keyFile, randomBytes(32).toString('base64url'));
  await expect(restoreService({ ...place, privateKey: pair.privateKey }, createReadStream(file))).rejects.toThrow('not in the file of the keys');
  expect(readdirSync(place.dir)).toEqual([]);
});

it('takes from an archive only what a backup holds', async () => {
  const encrypter = new Encrypter();
  encrypter.addRecipient(pair.publicKey);
  for (const name of ['../out', 'campaigns/../../out', '/out', 'lock.db', `campaigns/${'a'.repeat(32)}/x/y`]) {
    const archive = await encrypter.encrypt(await packTar([{ header: { name, size: 1, type: 'file' }, body: 'x' }]));
    await expect(restoreService({ ...emptyPlace(), privateKey: pair.privateKey }, Readable.from([archive])), name).rejects.toThrow('does not belong');
  }
  const link = await encrypter.encrypt(await packTar([{ header: { name: DATABASE_FILE, size: 0, type: 'symlink', linkname: '/etc/passwd' } }]));
  await expect(restoreService({ ...emptyPlace(), privateKey: pair.privateKey }, Readable.from([link]))).rejects.toThrow('does not belong');
});

it('refuses to make one that would not open: with other keys, or where there is no service', async () => {
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const options = { dir: running.dir, keys: randomBytes(32).toString('base64url'), to: pair.publicKey, code: 'test' };
  await expect(writeServiceBackup(options, nowhere)).rejects.toThrow('not in the file of the keys');
  await expect(writeServiceBackup({ ...options, dir: join(root, 'none') }, nowhere)).rejects.toThrow('no service');
});

it('says which campaign is damaged, and still saves it and the others', async () => {
  const slug = 'f'.repeat(32);
  const folder = join(running.dir, 'campaigns', slug);
  mkdirSync(folder);
  writeFileSync(join(folder, 'campaign.db'), 'not a database, long enough to be read as a header of one'.repeat(20));
  const database = new ServiceDatabase(join(running.dir, DATABASE_FILE));
  database.addCampaign(slug, 'Broken', new Date(), null);
  database.close();
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  const path = join(root, 'damaged.age');
  expect(await backUp(path)).toEqual({ campaigns: 2, damaged: [slug] });
  expect(said).toHaveBeenCalledOnce();
  said.mockRestore();
  const place = emptyPlace();
  expect(await restoreService({ ...place, privateKey: pair.privateKey }, createReadStream(path))).toMatchObject({ campaigns: 2, damaged: [slug] });
  expect(readFileSync(join(place.dir, 'campaigns', slug, 'campaign.db'), 'utf8')).toContain('not a database');
});
