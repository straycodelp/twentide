// Runs the program on the app's development server, so a change to a screen shows at once. Only the processes
// started here are stopped when the program closes.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

const PORT = 5173;
const URL = `http://localhost:${PORT}`;
const root = join(import.meta.dirname, '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (args: readonly string[], env: NodeJS.ProcessEnv = process.env) =>
  spawn(npm, [...args], { cwd: root, stdio: 'inherit', env, shell: process.platform === 'win32' });

async function ready(timeout: number): Promise<boolean> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      if ((await fetch(URL)).ok) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const built = spawnSync(npm, ['run', 'build', '-w', '@twentide/desktop'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
if (built.status !== 0) process.exit(built.status ?? 1);

const vite = run(['exec', '-w', '@twentide/app', '--', 'vite', '--port', String(PORT), '--strictPort', '--host', 'localhost']);
const stop = (): void => {
  if (process.platform === 'win32' && vite.pid) spawnSync('taskkill', ['/pid', String(vite.pid), '/t', '/f'], { stdio: 'ignore' });
  else vite.kill();
};
process.on('SIGINT', () => {
  stop();
  process.exit(130);
});

if (!(await ready(30_000))) {
  stop();
  throw new Error(`the development server did not start on ${URL}`);
}
const electron = run(['run', 'electron', '-w', '@twentide/desktop'], { ...process.env, TWENTIDE_DEV_URL: URL });
electron.on('exit', (code) => {
  stop();
  process.exit(code ?? 0);
});
