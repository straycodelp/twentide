// Tries an image of the service as it will run, with the files of deploy/: from two machines, behind what stands for the
// tunnel, a proxy at its address that writes the header Cloudflare writes; then behind a proxy of this machine.
//   node scripts/check-image.ts <image>
// Everything it makes in Docker is named twentide-check, and is taken away at the end.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [image] = process.argv.slice(2);
if (!image) throw new Error('check-image.ts <image>');
const NAME = 'twentide-check';
const HOST = 'play.example';
const TUNNEL_AT = '172.31.250.2';
const TUNNEL_PORT = 8080;
const ALONE_PORT = 18_788;
const VISITOR = '198.51.100.7';
const DEPLOY = join(import.meta.dirname, '../../../deploy');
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

/** In place of deploy/.env, which is of a real service. */
const NO_ENV = join(folder, 'none.env');
writeFileSync(NO_ENV, '');
const ALONE = ['compose', '--env-file', NO_ENV, '-p', NAME, '-f', join(DEPLOY, 'compose.yaml')];
const TUNNELLED = [...ALONE, '-f', join(DEPLOY, 'compose.cloudflare.yaml')];
let files = TUNNELLED;
let environment: Record<string, string> = {};
const compose = (...args: string[]): string =>
  execFileSync('docker', [...files, ...args], { encoding: 'utf8', env: { ...process.env, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const operator = (...args: string[]): string => compose('exec', '-T', 'service', 'node', PROGRAM, ...args);

/** Runs `script` on a machine of its own that reaches the service through the tunnel, and returns what it prints. */
const client = (script: string, tunnel: string): string =>
  docker('run', '--rm', '--network', `${NAME}-clients`, '--add-host', `${HOST}:${tunnel}`, '--entrypoint', 'node', image, '--input-type=module', '-e', script);

/** What stands for the tunnel. */
const PROXY = `import { createServer, request } from 'node:http';
  createServer((from, to) => {
    const headers = { ...from.headers, 'cf-connecting-ip': from.socket.remoteAddress.replace('::ffff:', '') };
    from.pipe(request({ host: 'service', port: 8788, method: from.method, path: from.url, headers }, (answer) => {
      to.writeHead(answer.statusCode, answer.headers);
      answer.pipe(to);
    }).on('error', () => to.destroy()));
  }).listen(${TUNNEL_PORT});`;

const AT = `http://${HOST}:${TUNNEL_PORT}`;
const WATCHER = randomBytes(32).toString('base64url');
const POST = `const post = (path, body, cookie = '') => fetch('${AT}/api/' + path, { method: 'POST', headers: { origin: 'https://${HOST}', 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', 'cf-connecting-ip': '203.0.113.9', cookie }, body: JSON.stringify(body) });`;

function clean(): void {
  tidy('rm', '-f', `${NAME}-tunnel`);
  spawnSync('docker', ['compose', '-p', NAME, 'down', '-v'], { stdio: 'ignore' });
  tidy('network', 'rm', `${NAME}-clients`);
  tidy('volume', 'rm', `${NAME}-restored`);
}

function checkFiles(): void {
  const found = docker('run', '--rm', '--entrypoint', 'find', image ?? '', '/app', '-type', 'f').split('\n');
  deepEqual(found.filter((file) => !FILES.some((known) => known.test(file))), [], 'files that do not belong in the image');
  for (const known of FILES) ok(found.some((file) => known.test(file)), `the image has no ${known.source}`);
  equal(docker('image', 'inspect', image ?? '', '--format', '{{.Config.User}}'), 'node');
  say(`files: ${found.length}, each expected`);
}

/** The real one starts as it is told to, reads its token and refuses this one, which is none. */
function checkTunnel(): void {
  const { stderr } = spawnSync('docker', [...TUNNELLED, 'run', '--rm', '--no-deps', 'tunnel'], { encoding: 'utf8', env: { ...process.env, ...environment } });
  match(stderr, /Provided Tunnel token is not valid/);
  say('the tunnel reads its token');
}

function start(): string {
  const pair = once('backup-key');
  const publicKey = /age1[0-9a-z]+/.exec(pair)?.[0] ?? '';
  writeFileSync(join(folder, 'private.key'), pair);
  docker('run', '--rm', '-v', `${folder}:/out`, '--user', 'root', '--entrypoint', 'sh', image ?? '', '-c', `install -d -m 700 /out/secrets && node ${PROGRAM} key > /out/secrets/service.keys && echo none > /out/secrets/tunnel.token && echo ${WATCHER} > /out/secrets/health.secret && chown -R 1000:1000 /out/secrets`);
  environment = { TWENTIDE_IMAGE: image ?? '', TWENTIDE_HOST: HOST, TWENTIDE_SECRETS: secrets, TWENTIDE_BACKUP_TO: publicKey, TWENTIDE_MAIL: 'console', TWENTIDE_HEALTH_SECRET_FILE: '/secrets/health.secret' };
  checkTunnel();
  compose('up', '-d', '--wait', 'service');
  equal(docker('ps', '-q', '-f', `label=com.docker.compose.project=${NAME}`, '-f', 'publish=1-65535'), '', 'a port is published');
  docker('network', 'create', `${NAME}-clients`);
  docker('create', '--name', `${NAME}-tunnel`, '--network', `${NAME}-clients`, '--entrypoint', 'node', image ?? '', '--input-type=module', '-e', PROXY);
  docker('network', 'connect', '--ip', TUNNEL_AT, 'twentide-edge', `${NAME}-tunnel`);
  docker('start', `${NAME}-tunnel`);
  return docker('inspect', `${NAME}-tunnel`, '--format', `{{(index .NetworkSettings.Networks "${NAME}-clients").IPAddress}}`);
}

/** Signs in with the operator's link, and makes a campaign, which starts a process of its own. */
function makeCampaign(tunnel: string): string {
  operator('invite', 'sam@example.com');
  const token = operator('link', 'sam@example.com').split('#t=')[1];
  const slug = client(`${POST}
    for (let i = 0; i < 50; i++) { if ((await fetch('${AT}/health').catch(() => null))?.ok) break; await new Promise((done) => setTimeout(done, 200)); }
    const entered = await post('sign-in/link', { token: '${token}' });
    const cookie = entered.headers.get('set-cookie').split(';')[0];
    const made = await (await post('campaigns', { operation: '${'A'.repeat(22)}', name: 'Trial', dmName: 'Sam' }, cookie)).json();
    const page = await fetch('${AT}/c/' + made.slug + '/');
    console.log(made.slug, page.status);`, tunnel);
  match(slug, /^[0-9a-f]{32} 200$/);
  say('a campaign was made, and its page served');
  return slug.split(' ')[0] ?? '';
}

/** Told in full to who has the secret, and the disk of the data is read from inside the container. */
function checkHealth(tunnel: string): void {
  equal(client(`console.log(await (await fetch('${AT}/health')).text());`, tunnel), '{"data":"ok"}');
  const said = client(`console.log(await (await fetch('${AT}/health', { headers: { authorization: 'Bearer ${WATCHER}' } })).text());`, tunnel);
  match(said, /^{"data":"ok","mail":"unknown","disk":"(ok|low)"}$/);
  say(`health: ${said}`);
}

/** Each is counted by its own address, and neither by the one it claims. */
function checkVisitors(tunnel: string): void {
  const visit = `${POST}
    const { networkInterfaces } = await import('node:os');
    const { request } = await (await post('sign-in', { email: 'sam@example.com' })).json();
    await post('sign-in/code', { request, code: 'x' });
    console.log(Object.values(networkInterfaces()).flat().find((i) => !i.internal && i.family === 'IPv4').address);`;
  const first = client(visit, tunnel);
  // Holds the address of the first, which the second would be given.
  const holder = docker('run', '-d', '--network', `${NAME}-clients`, '--entrypoint', 'sleep', image ?? '', '60');
  try {
    const second = client(visit, tunnel);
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

/** deploy/fetch-backup.sh, with an `ssh` that gives 1 MB: how many copies stay, and which. */
function checkFetch(): void {
  const script = `mkdir /tmp/bin && printf '#!/bin/sh\\nprintf age-encryption.org/v1; head -c 1000000 /dev/zero\\n' > /tmp/bin/ssh && chmod +x /tmp/bin/ssh
    export PATH=/tmp/bin:$PATH
    for day in 1 2 3 4 5; do mkdir -p /tmp/b; head -c 1000000 /dev/zero > /tmp/b/twentide-2026-01-0$day.tar.age; done
    echo mine > /tmp/b/notes.txt
    KEPT=5 sh /deploy/fetch-backup.sh host /tmp/b && ls /tmp/b | tr '\\n' ' ' && echo
    KEPT_MB=3 sh /deploy/fetch-backup.sh host /tmp/b && ls /tmp/b | wc -l
    head -c 3000000 /dev/zero > /tmp/b/twentide-2026-01-01.tar.age
    KEPT_MB=1 sh /deploy/fetch-backup.sh host /tmp/b && ls /tmp/b | wc -l
    KEPT_MB=0 sh /deploy/fetch-backup.sh host /tmp/b || echo refused`;
  const [five = '', ...rest] = docker('run', '--rm', '-v', `${DEPLOY}:/deploy:ro`, '--entrypoint', 'sh', image ?? '', '-c', script).split('\n');
  match(five, /^notes\.txt twentide-2026-01-02\S+ .*twentide-2026-01-05\S+ twentide-\S+ $/);
  // With what is not a backup, which is never touched.
  deepEqual(rest, ['4', '2', 'refused']);
  say('the copies fetched stay within their number and their space');
}

function checkStop(): void {
  const from = Date.now();
  const id = docker('ps', '-q', '-f', `label=com.docker.compose.project=${NAME}`);
  compose('stop');
  equal(docker('inspect', id, '--format', '{{.State.ExitCode}}'), '0');
  say(`stopped in ${((Date.now() - from) / 1000).toFixed(1)} s`);
}

/** Without the tunnel: on a port of this machine alone, whose proxy says who connects. */
async function checkAlone(): Promise<void> {
  tidy('rm', '-f', `${NAME}-tunnel`);
  compose('down');
  files = ALONE;
  const { ports } = (JSON.parse(compose('config', '--format', 'json')) as { services: { service: { ports: { host_ip: string }[] } } }).services.service;
  deepEqual(ports.map((port) => port.host_ip), ['127.0.0.1'], 'the port is not of this machine alone');
  environment = { ...environment, TWENTIDE_AT: `127.0.0.1:${ALONE_PORT}`, TWENTIDE_BACKUP_TO: '' };
  compose('up', '-d', '--wait');
  const response = await fetch(`http://127.0.0.1:${ALONE_PORT}/api/sign-in/code`, {
    method: 'POST',
    headers: { origin: `https://${HOST}`, 'content-type': 'application/json', 'x-forwarded-for': VISITOR, 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ request: 'x', code: 'x' }),
  });
  ok(response.status < 500, `the service answered ${response.status}`);
  match(operator('log', 'action=wrongCode'), new RegExp(`from=${VISITOR.replaceAll('.', '\\.')}\\b`));
  say('without the tunnel: reached on this machine, with the visitor its proxy names');
}

clean();
try {
  checkFiles();
  const tunnel = start();
  const slug = makeCampaign(tunnel);
  checkHealth(tunnel);
  checkVisitors(tunnel);
  checkBackup(slug);
  checkFetch();
  checkStop();
  await checkAlone();
} catch (error) {
  process.stderr.write(spawnSync('docker', ['logs', '--tail', '20', `${NAME}-tunnel`], { encoding: 'utf8' }).stderr);
  process.stderr.write(spawnSync('docker', ['logs', '--tail', '20', `${NAME}-service-1`], { encoding: 'utf8' }).stderr);
  throw error;
} finally {
  clean();
  rmSync(folder, { recursive: true, force: true });
}
