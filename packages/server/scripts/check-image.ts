// Tries an image of the service as it will run: with deploy/compose.yaml, behind a Traefik, from two machines.
//   node scripts/check-image.ts <image>
// Everything it makes in Docker is named twentide-check, and is taken away at the end.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [image] = process.argv.slice(2);
if (!image) throw new Error('check-image.ts <image>');
const NAME = 'twentide-check';
const HOST = 'play.example';
const TRAEFIK = 'traefik:v3.6.1';
const TRAEFIK_AT = '172.31.250.2';
const PROGRAM = '/app/packages/server/dist/service.mjs';
const FILES = [
  /^\/app\/LICENSE$/,
  /^\/app\/packages\/app\/dist\/(index\.html|licenses\.md|assets\/[\w.-]+)$/,
  /^\/app\/packages\/server\/dist\/(service\.mjs|worker\.mjs|licenses\.md)$/,
  /^\/app\/packs\/srd\/srd52-[\w.-]+\.twentide\.json$/,
];

const folder = mkdtempSync(join(tmpdir(), NAME));
const secrets = join(folder, 'secrets');
const docker = (...args: string[]): string => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
/** The same, whatever comes of it. */
const tidy = (...args: string[]): void => void spawnSync('docker', args, { stdio: 'ignore' });
const once = (...args: string[]): string => docker('run', '--rm', image, ...args);
const say = (text: string): void => void process.stdout.write(`${text}\n`);

let environment: Record<string, string> = {};
const compose = (...args: string[]): string =>
  execFileSync('docker', ['compose', '-p', NAME, '-f', join(import.meta.dirname, '../../../deploy/compose.yaml'), ...args], { encoding: 'utf8', env: { ...process.env, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const operator = (...args: string[]): string => compose('exec', '-T', 'service', 'node', PROGRAM, ...args);

/** Runs `script` on a machine of its own that reaches the service through Traefik, and returns what it prints. */
const client = (script: string, traefik: string): string =>
  docker('run', '--rm', '--network', `${NAME}-clients`, '--add-host', `${HOST}:${traefik}`, '-e', 'NODE_TLS_REJECT_UNAUTHORIZED=0', '-e', 'NODE_NO_WARNINGS=1', '--entrypoint', 'node', image, '--input-type=module', '-e', script);

const POST = `const post = (path, body, cookie = '') => fetch('https://${HOST}/api/' + path, { method: 'POST', headers: { origin: 'https://${HOST}', 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', cookie }, body: JSON.stringify(body) });`;

function clean(): void {
  tidy('rm', '-f', `${NAME}-traefik`);
  spawnSync('docker', ['compose', '-p', NAME, 'down', '-v'], { stdio: 'ignore' });
  tidy('network', 'rm', `${NAME}-clients`);
  tidy('volume', 'rm', `${NAME}-restored`);
}

function checkFiles(): void {
  const files = docker('run', '--rm', '--entrypoint', 'find', image ?? '', '/app', '-type', 'f').split('\n');
  deepEqual(files.filter((file) => !FILES.some((known) => known.test(file))), [], 'files that do not belong in the image');
  for (const known of FILES) ok(files.some((file) => known.test(file)), `the image has no ${known.source}`);
  equal(docker('image', 'inspect', image ?? '', '--format', '{{.Config.User}}'), 'node');
  say(`files: ${files.length}, each expected`);
}

function start(): string {
  const pair = once('backup-key');
  const publicKey = /age1[0-9a-z]+/.exec(pair)?.[0] ?? '';
  writeFileSync(join(folder, 'private.key'), pair);
  docker('run', '--rm', '-v', `${folder}:/out`, '--user', 'root', '--entrypoint', 'sh', image ?? '', '-c', `install -d -m 700 /out/secrets && node ${PROGRAM} key > /out/secrets/service.keys && chown -R 1000:1000 /out/secrets`);
  environment = { TWENTIDE_IMAGE: image ?? '', TWENTIDE_HOST: HOST, TWENTIDE_SECRETS: secrets, TWENTIDE_BACKUP_TO: publicKey, TWENTIDE_MAIL: 'console' };
  compose('up', '-d', '--wait', '--pull', 'never');
  docker('network', 'create', `${NAME}-clients`);
  docker('create', '--name', `${NAME}-traefik`, '--network', `${NAME}-clients`, '-v', '/var/run/docker.sock:/var/run/docker.sock:ro', TRAEFIK,
    '--entrypoints.websecure.address=:443', '--providers.docker=true', '--providers.docker.exposedbydefault=false', `--providers.docker.constraints=Label(\`com.docker.compose.project\`,\`${NAME}\`)`);
  docker('network', 'connect', '--ip', TRAEFIK_AT, 'twentide-edge', `${NAME}-traefik`);
  docker('start', `${NAME}-traefik`);
  return docker('inspect', `${NAME}-traefik`, '--format', `{{(index .NetworkSettings.Networks "${NAME}-clients").IPAddress}}`);
}

/** Signs in with the operator's link, and makes a campaign, which starts a process of its own. */
function makeCampaign(traefik: string): string {
  operator('invite', 'sam@example.com');
  const token = operator('link', 'sam@example.com').split('#t=')[1];
  const slug = client(`${POST}
    for (let i = 0; i < 50; i++) { if ((await fetch('https://${HOST}/health').catch(() => null))?.ok) break; await new Promise((done) => setTimeout(done, 200)); }
    const entered = await post('sign-in/link', { token: '${token}' });
    const cookie = entered.headers.get('set-cookie').split(';')[0];
    const made = await (await post('campaigns', { operation: '${'A'.repeat(22)}', name: 'Trial', dmName: 'Sam' }, cookie)).json();
    const page = await fetch('https://${HOST}/c/' + made.slug + '/');
    console.log(made.slug, page.status);`, traefik);
  match(slug, /^[0-9a-f]{32} 200$/);
  say('a campaign was made, and its page served');
  return slug.split(' ')[0] ?? '';
}

/** Each is counted by its own address, and neither by the one it claims. */
function checkVisitors(traefik: string): void {
  const visit = `${POST}
    const { networkInterfaces } = await import('node:os');
    const { request } = await (await post('sign-in', { email: 'sam@example.com' })).json();
    await post('sign-in/code', { request, code: 'x' });
    console.log(Object.values(networkInterfaces()).flat().find((i) => !i.internal && i.family === 'IPv4').address);`;
  const first = client(visit, traefik);
  // Holds the address of the first, which the second would be given.
  const holder = docker('run', '-d', '--network', `${NAME}-clients`, '--entrypoint', 'sleep', image ?? '', '60');
  try {
    const second = client(visit, traefik);
    ok(first !== second, 'the two visitors had one address');
    const counted = [...operator('log', 'action=wrongCode').matchAll(/from=(\S+)/g)].map((found) => found[1]);
    deepEqual(counted, [first, second]);
    say(`two visitors, counted apart: ${counted.join(', ')}`);
  } finally {
    tidy('rm', '-f', holder);
  }
}

function checkBackup(slug: string): void {
  const archive = join(folder, 'service.age');
  writeFileSync(archive, execFileSync('docker', ['exec', docker('ps', '-q', '-f', `label=com.docker.compose.project=${NAME}`), 'node', PROGRAM, 'backup'], { maxBuffer: 256 * 1024 * 1024 }));
  const restored = docker('run', '--rm', '-v', `${NAME}-restored:/data`, '-v', `${folder}:/in:ro`, '--tmpfs', '/keys:mode=1777', '-e', `TWENTIDE_ORIGIN=https://${HOST}`, '-e', 'TWENTIDE_MAIL=console', '-e', 'TWENTIDE_KEY_FILE=/keys/service.keys',
    '--entrypoint', 'sh', image ?? '', '-c', `node ${PROGRAM} restore /in/private.key < /in/service.age && ls /data/campaigns && cat /keys/service.keys`);
  match(restored, /campaigns: 1/);
  ok(restored.includes(slug));
  ok(restored.includes(readFileSync(join(secrets, 'service.keys'), 'utf8').trim()));
  say('the backup was restored in an empty volume');
}

function checkStop(): void {
  const from = Date.now();
  const id = docker('ps', '-q', '-f', `label=com.docker.compose.project=${NAME}`);
  compose('stop');
  equal(docker('inspect', id, '--format', '{{.State.ExitCode}}'), '0');
  say(`stopped in ${((Date.now() - from) / 1000).toFixed(1)} s`);
}

clean();
try {
  checkFiles();
  const traefik = start();
  const slug = makeCampaign(traefik);
  checkVisitors(traefik);
  checkBackup(slug);
  checkStop();
} catch (error) {
  process.stderr.write(spawnSync('docker', ['logs', '--tail', '20', `${NAME}-traefik`], { encoding: 'utf8' }).stderr);
  process.stderr.write(spawnSync('docker', ['logs', '--tail', '20', `${NAME}-service-1`], { encoding: 'utf8' }).stderr);
  throw error;
} finally {
  clean();
  rmSync(folder, { recursive: true, force: true });
}
