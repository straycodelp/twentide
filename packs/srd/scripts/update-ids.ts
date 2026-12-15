// Adds the pack's new ids to ids.snapshot.txt. It never removes one: a published id never stops working,
// so an id that is neither an entry nor an alias of the pack is an error to fix in the pack, not in the snapshot.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parsePack } from '@twentide/core/packs';
import { PACK_FILE, SNAPSHOT_FILE } from '../src/load.ts';

const pack = parsePack(JSON.parse(readFileSync(PACK_FILE, 'utf8')));
const current = Object.keys(pack.entries);
const known = existsSync(SNAPSHOT_FILE) ? readFileSync(SNAPSHOT_FILE, 'utf8').trim().split('\n').filter(Boolean) : [];
const lost = known.filter((id) => !(id in pack.entries) && !(id in (pack.aliases ?? {})));
if (lost.length > 0) {
  process.stderr.write(`ids neither entries nor aliases of the pack: ${lost.slice(0, 10).join(', ')}\n`);
  process.exit(1);
}
const all = [...new Set([...known, ...current])].toSorted();
writeFileSync(SNAPSHOT_FILE, `${all.join('\n')}\n`);
process.stdout.write(`${all.length - known.length} ids added, ${all.length} in the snapshot\n`);
