// Tries an update without an installer: builds the program of an earlier commit (by default the last tag) in a
// temporary checkout, then runs the test that opens its campaign with the program built here.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const ENGINE = 'vendor/srd-rules-engine';
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const npm = (cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): number => {
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return spawnSync(command, [...args], { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1;
};
const build = (cwd: string): number => npm(cwd, ['run', 'build', '-w', '@twentide/app']) || npm(cwd, ['run', 'build', '-w', '@twentide/desktop']);

const from = process.argv[2] ?? git(root, 'describe', '--tags', '--abbrev=0');
const commit = git(root, 'rev-parse', '--verify', `${from}^{commit}`);
const engine = git(root, 'ls-tree', commit, ENGINE).split(/\s+/)[2] ?? '';
const old = mkdtempSync(join(tmpdir(), 'twentide-old-'));
let failed = 1;
try {
  git(root, 'worktree', 'add', '--detach', old, commit);
  git(join(root, ENGINE), 'worktree', 'add', '--detach', join(old, ENGINE), engine);
  failed =
    npm(old, ['ci']) ||
    build(old) ||
    build(root) ||
    npm(root, ['exec', '--', 'playwright', 'test', '-c', 'packages/desktop/e2e', 'upgrade'], { ...process.env, TWENTIDE_OLD: old });
} finally {
  rmSync(old, { recursive: true, force: true, maxRetries: 5 });
  git(join(root, ENGINE), 'worktree', 'prune');
  git(root, 'worktree', 'prune');
}
process.exit(failed);
