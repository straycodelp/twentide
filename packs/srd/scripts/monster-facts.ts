// Writes src/monster-facts.json from the official English PDF: the initiative and the legendary uses of each monster of the
// pack, by id. Run: npm run facts:pdf -w @twentide/srd (downloads the PDF into .pdf/ as check:pdf does).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseContentPack } from '@twentide/core/packs';
import { PACK_FILE } from '../src/load.ts';
import { monsterFacts, type MonsterFacts } from '../src/monster-facts.ts';
import { normalise } from '../src/pdf-check.ts';
import { readPdfLines } from '../src/pdf-text.ts';

const NAME = 'SRD_CC_v5.2.1.pdf';
const CACHE = new URL('../.pdf/', import.meta.url);
const OUT = new URL('../src/monster-facts.json', import.meta.url);

mkdirSync(CACHE, { recursive: true });
const file = new URL(NAME, CACHE);
if (!existsSync(file)) {
  const response = await fetch(`https://media.dndbeyond.com/compendium-images/srd/5.2/${NAME}`);
  if (!response.ok) throw new Error(`Cannot download the PDF: HTTP ${response.status}`);
  writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
}

const byTitle = monsterFacts(await readPdfLines(file));
const pack = parseContentPack(JSON.parse(readFileSync(PACK_FILE, 'utf8')));
const found: Record<string, MonsterFacts> = {};
const missing: string[] = [];
for (const [id, entry] of Object.entries(pack.entries).toSorted(([a], [b]) => a.localeCompare(b))) {
  if (entry.kind !== 'monster') continue;
  // A form ("Werewolf, Hybrid Form") is the creature of the one stat block that the PDF gives.
  const name = (entry.text['en']?.['name'] ?? '').split(', ')[0] ?? '';
  const facts = byTitle.get(normalise(name));
  if (facts && Object.keys(facts).length > 0) found[id] = facts;
  else missing.push(id);
}
writeFileSync(OUT, `${JSON.stringify(found, null, 2)}\n`);
process.stdout.write(`${Object.keys(found).length} monsters with facts; without a stat block in the PDF: ${missing.join(', ') || 'none'}\n`);
