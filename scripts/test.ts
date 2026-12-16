// Runs every test suite. On Windows the working directory's drive letter is made uppercase first: a lowercase
// one (as some editors give it) makes Vitest load twice and collect no test.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const upper = (path: string): string => (process.platform === 'win32' ? path.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : path);
const root = upper(join(import.meta.dirname, '..'));
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const filters = process.argv.slice(2);

function run(cwd: string, args: readonly string[]): void {
  const { status } = spawnSync(process.execPath, [vitest, 'run', ...args], { cwd, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

run(root, filters);
if (filters.length === 0) run(join(root, 'vendor', 'srd-rules-engine'), ['--testTimeout=30000']);
