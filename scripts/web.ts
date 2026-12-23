// Runs the service on this machine, to see its pages before they are published. Its data stays in .local/web, and
// the emails to sign in are written here instead of being sent. Ctrl+C stops it.
//   npm run web [email]
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ORIGIN = 'http://localhost:8788';
const root = join(import.meta.dirname, '..');
const local = join(root, '.local', 'web');
const keyFile = join(local, 'service.keys');
const program = join(root, 'packages', 'server', 'dist', 'service.mjs');
const email = process.argv[2] ?? 'dm@example.com';
const env = { ...process.env, TWENTIDE_DATA: join(local, 'data'), TWENTIDE_KEY_FILE: keyFile, TWENTIDE_ORIGIN: ORIGIN, TWENTIDE_MAIL: 'console' };

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
for (const workspace of ['@twentide/app', '@twentide/server']) {
  const built = spawnSync(npm, ['run', 'build', '-w', workspace], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}
mkdirSync(local, { recursive: true });
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('base64url'), { mode: 0o600 });

process.stdout.write(`\nOpen this link to sign in as ${email}, good for a day:\n`);
const linked = spawnSync(process.execPath, [program, 'link', email], { env, stdio: 'inherit' });
if (linked.status !== 0) process.exit(linked.status ?? 1);
spawn(process.execPath, [program], { env, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
