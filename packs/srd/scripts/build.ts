// Builds srd52-<version>.twentide.json from the pinned rules engine. Run: npm run build -w @twentide/srd
import { writeFileSync } from 'node:fs';
import { packBytes, packHash } from '@twentide/core/packs';
import { convertSrd } from '../src/convert.ts';
import { loadSource, PACK_FILE } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';

const pack = convertSrd(loadSource(), SRD_OPTIONS);
const bytes = packBytes(pack);
writeFileSync(PACK_FILE, bytes);
process.stdout.write(`${Object.keys(pack.entries).length} entries, ${bytes.length} bytes, hash ${packHash(pack)}\n`);
