// Checks a pack file as the program does when it is added to a campaign, and names every mistake:
//   npm run check-pack -- <file> [the packs it requires, but for the SRD's]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundle } from '../packages/server/scripts/bundle.ts';
import type { PackFile } from '../packages/server/src/packs.ts';

const root = join(import.meta.dirname, '..');
const [file, ...others] = process.argv.slice(2);
if (file === undefined) {
  console.error("Usage: npm run check-pack -- <file> [the packs it requires, but for the SRD's]");
  process.exit(2);
}

// The rules engine runs only once bundled.
const out = join(root, 'packages', 'server', 'dist', 'check-pack.mjs');
await bundle(join(root, 'packages', 'server', 'src', 'check-pack.ts'), out);
const { packReport } = (await import(pathToFileURL(out).href)) as typeof import('../packages/server/src/check-pack.ts');

const srd = join(root, 'packs', 'srd');
const builtIn = readdirSync(srd)
  .filter((name) => name.endsWith('.twentide.json'))
  .map((name): PackFile => {
    const json = JSON.parse(readFileSync(join(srd, name), 'utf8')) as { id: string, visibility: string };
    return { id: json.id, visibility: json.visibility, json };
  });

// npm runs this from the root of the repository: a path is read from where the command was given.
const from = (path: string): string => resolve(process.env['INIT_CWD'] ?? process.cwd(), path);
const { ok, lines } = await packReport(from(file), others.map(from), builtIn);
(ok ? console.log : console.error)(lines.join('\n'));
if (!ok) process.exitCode = 1;
