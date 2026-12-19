// Adds the pack's new ids and action keys to ids.snapshot.txt. It never removes one: a published name never stops working,
// so one that the pack neither has nor retires through an alias is an error to fix in the pack.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseContentPack } from '@twentide/core/packs';
import { PACK_FILE, SNAPSHOT_FILE } from '../src/load.ts';
import { publishedNames } from '../src/published.ts';

const pack = parseContentPack(JSON.parse(readFileSync(PACK_FILE, 'utf8')));
const current = publishedNames(pack);
const known = existsSync(SNAPSHOT_FILE) ? readFileSync(SNAPSHOT_FILE, 'utf8').trim().split('\n').filter(Boolean) : [];
const kept = new Set([...current, ...Object.keys(pack.aliases ?? {})]);
const lost = known.filter((name) => !kept.has(name));
if (lost.length > 0) {
  process.stderr.write(`neither in the pack nor aliases of it: ${lost.slice(0, 10).join(', ')}\n`);
  process.exit(1);
}
const all = [...new Set([...known, ...current])].toSorted();
writeFileSync(SNAPSHOT_FILE, `${all.join('\n')}\n`);
process.stdout.write(`${all.length - known.length} names added, ${all.length} in the snapshot\n`);
