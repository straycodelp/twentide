import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { licenceOf, packageFolders } from '../scripts/licences.ts';

const made: string[] = [];
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'twentide-licence-'));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the licences of the bundled packages', () => {
  it('finds each package once, scoped and nested ones too, and not our own files', () => {
    expect(
      packageFolders(['packages/server/src/a.ts', 'node_modules/ws/lib/a.js', '..\\..\\node_modules\\ws\\b.js', 'node_modules/@noble/hashes/x.js', 'node_modules/ws/index.js', 'node_modules/a/node_modules/b/i.js']),
    ).toEqual(['../../node_modules/ws', 'node_modules/@noble/hashes', 'node_modules/a/node_modules/b', 'node_modules/ws']);
  });

  it('gives the text, and stops on a package without one', () => {
    const manifest = JSON.stringify({ name: 'x', version: '1.0.0', license: 'MIT' });
    expect(licenceOf(folder({ 'package.json': manifest, LICENSE: 'The text' }))).toBe('## x - 1.0.0 (MIT)\n\nThe text\n');
    expect(() => licenceOf(folder({ 'package.json': manifest }))).toThrow('x has no licence file');
  });
});
