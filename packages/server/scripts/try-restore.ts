// Tries a backup of the service: restores it into an empty folder, opens every campaign as its DM does, and deletes
// what was restored. Nothing goes out, and the running service is not touched. For now and then, on the machine where
// the private key is: a backup nobody ever opened may not open.
//   npm run try-restore -w @twentide/server -- <private key file> <backup>
import { createReadStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import type { DeskMessage, DeskSnapshot } from '../src/bridge.ts';
import { bundle } from './bundle.ts';

const ORIGIN = 'http://localhost';
const OPEN_MS = 60_000;
const [keyPath, backupPath] = process.argv.slice(2);
if (keyPath === undefined || backupPath === undefined) throw new Error('try-restore <private key file> <backup>');
// npm runs this in the folder of the package.
const from = process.env['INIT_CWD'] ?? process.cwd();
const privateKey = readFileSync(resolve(from, keyPath), 'utf8').split('\n').find((line) => line.startsWith('AGE-SECRET-KEY-')) ?? '';
const say = (text: string): void => void process.stdout.write(`${text}\n`);

const root = join(import.meta.dirname, '..');
const folder = mkdtempSync(join(tmpdir(), 'twentide-try-restore-'));
const clean = (): void => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
// What is restored can be read: it does not stay when this is interrupted.
process.once('exit', clean);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));

const dir = join(folder, 'data');
const keyFile = join(folder, 'service.keys');
const worker = join(folder, 'worker.mjs');
const built = join(folder, 'service.mjs');
await Promise.all([bundle(join(root, 'src/service/worker.ts'), worker), bundle(join(root, 'src/service/index.ts'), built)]);
const { accountsSecret, DATABASE_FILE, parseServiceKeys, restoreService, Service, ServiceDatabase, SERVICE_LIMITS } = (await import(pathToFileURL(built).href)) as typeof import('../src/service/index.ts');

interface Owned {
  readonly slug: string
  readonly email: string | null
}

function ownedCampaigns(): Owned[] {
  const db = new DatabaseSync(join(dir, DATABASE_FILE), { readOnly: true });
  try {
    return db.prepare(`SELECT slug, (SELECT email FROM roles JOIN accounts ON id = account WHERE campaign = slug AND role = 'dm') AS email FROM campaigns ORDER BY slug`)
      .all().map(({ slug, email }) => ({ slug: String(slug), email: email === null ? null : String(email) }));
  } finally {
    db.close();
  }
}

/** What signs each DM in, once: no email goes out. */
async function tokensOf(emails: ReadonlySet<string>, secret: string): Promise<ReadonlyMap<string, string>> {
  const database = new ServiceDatabase(join(dir, DATABASE_FILE));
  try {
    const signIns = database.signIns({ origin: ORIGIN, registration: 'invite', secret, emailsPerDay: SERVICE_LIMITS.emailsPerDay });
    const tokens = new Map<string, string>();
    for (const email of emails) tokens.set(email, await signIns.operatorLink(email));
    return tokens;
  } finally {
    database.close();
  }
}

async function signIn(port: number, token: string): Promise<string> {
  const entered = await fetch(`http://127.0.0.1:${port}/api/sign-in/link`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
  const cookie = entered.headers.get('set-cookie')?.split(';')[0];
  if (!entered.ok || cookie === undefined) throw new Error(`its DM cannot sign in (${entered.status})`);
  return cookie;
}

/** What the DM's screens are first told of the campaign. */
function firstSnapshot(port: number, slug: string, cookie: string): Promise<DeskSnapshot> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/c/${slug}/dm`, { headers: { origin: ORIGIN, cookie }, handshakeTimeout: OPEN_MS });
  return new Promise<DeskSnapshot>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`nothing in ${OPEN_MS / 1000} s`)), OPEN_MS);
    socket.on('error', fail).on('close', () => {
      clearTimeout(timer);
      fail(new Error('the connection was closed'));
    });
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as DeskMessage;
      if (message.t === 'snapshot') done(message.snapshot);
    });
  }).finally(() => socket.terminate());
}

function contents({ phase, view, packs, unreadablePacks }: DeskSnapshot): string {
  if (phase !== 'open' || view?.kind !== 'dm') throw new Error(`it is "${phase}"`);
  if (unreadablePacks.length > 0) throw new Error(`packs that cannot be read: ${unreadablePacks.join(', ')}`);
  const { members, characters } = view.state;
  return `members ${Object.keys(members).length}, characters ${Object.keys(characters).length}, packs ${packs.length}`;
}

/** Returns how many campaigns do not open. */
async function openAll(owned: readonly Owned[]): Promise<number> {
  const keys = parseServiceKeys(readFileSync(keyFile, 'utf8'));
  const tokens = await tokensOf(new Set(owned.flatMap(({ email }) => email ?? [])), accountsSecret(keys));
  const service = Service.open({
    dir,
    keys,
    packs: [join(root, '../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
    code: 'try-restore',
    mailer: async () => {},
    appDir: null,
    origin: ORIGIN,
    worker,
    limits: { signInsPerMinute: Infinity, clientPerMinute: Infinity, idleMs: 1000 },
  });
  try {
    const port = await service.listen('127.0.0.1', 0);
    const cookies = new Map<string, string>();
    let closed = 0;
    for (const { slug, email } of owned) {
      try {
        if (email === null) throw new Error('it has no DM');
        const cookie = cookies.get(email) ?? (await signIn(port, tokens.get(email) ?? ''));
        cookies.set(email, cookie);
        say(`${slug}: ${contents(await firstSnapshot(port, slug, cookie))}`);
      } catch (error) {
        closed++;
        say(`${slug}: does not open: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return closed;
  } finally {
    await service.stop();
  }
}

try {
  const { made, campaigns } = await restoreService({ dir, keyFile, privateKey }, createReadStream(resolve(from, backupPath)));
  say(`restored the service of ${made}, campaigns: ${campaigns}`);
  const closed = await openAll(ownedCampaigns());
  say(closed === 0 ? 'every campaign opens' : `campaigns that do not open: ${closed}`);
  if (closed > 0) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
