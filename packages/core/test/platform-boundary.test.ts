// The platform boundary is enforced by the compiler: core and table build with the ES2023 library
// and no ambient types, so DOM and Node APIs are type errors. This test proves the check still bites.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
const fixture = fileURLToPath(new URL('./fixtures/dom/tsconfig.json', import.meta.url));

describe('platform boundary', () => {
  let status: number | null;
  let output: string;

  beforeAll(() => {
    const run = spawnSync(process.execPath, [tsc, '-p', fixture, '--pretty', 'false'], { encoding: 'utf8' });
    status = run.status;
    output = run.stdout + run.stderr;
  });

  it('rejects a DOM API in platform-free code', () => {
    expect(status).not.toBe(0);
    expect(output).toMatch(/uses-dom\.ts.*Cannot find name 'document'/);
  });

  it('rejects a Node API in platform-free code', () => {
    expect(output).toMatch(/uses-node\.ts.*Cannot find name 'process'/);
  });
});
