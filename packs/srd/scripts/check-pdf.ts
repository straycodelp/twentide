// Compares the committed pack with the official SRD PDFs. Run: npm run check:pdf -w @twentide/srd
// The PDFs are downloaded once into .pdf/ (not committed); the full list of differences is written there too.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseContentPack } from '@twentide/core/packs';
import { PACK_FILE } from '../src/load.ts';
import { comparePack, type CheckedEntry, type CheckedLang } from '../src/pdf-check.ts';
import { readPdfLines } from '../src/pdf-text.ts';

const BASE = 'https://media.dndbeyond.com/compendium-images/srd/5.2/';
const PDFS: Record<CheckedLang, string> = { en: 'SRD_CC_v5.2.1.pdf', it: 'IT_SRD_CC_v5.2.1.pdf' };
const CACHE = new URL('../.pdf/', import.meta.url);

async function cached(name: string): Promise<URL> {
  const file = new URL(name, CACHE);
  if (existsSync(file)) return file;
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`Cannot download ${BASE + name}: HTTP ${response.status}`);
  writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  return file;
}

mkdirSync(CACHE, { recursive: true });
const pack = parseContentPack(JSON.parse(readFileSync(PACK_FILE, 'utf8')));

for (const [lang, name] of Object.entries(PDFS) as [CheckedLang, string][]) {
  const entries = Object.entries(pack.entries).map(([id, e]) => ({ id, kind: e.kind, text: e.text[lang] ?? {}, data: e.data }));
  const report = comparePack(entries as CheckedEntry[], await readPdfLines(await cached(name)), lang);
  writeFileSync(new URL(`report-${lang}.json`, CACHE), `${JSON.stringify(report, null, 2)}\n`);
  const { monsters, sentences } = report;
  process.stdout.write(
    [
      `${lang}: ${name}`,
      `  names not in the PDF: ${report.namesNotInPdf.length}`,
      `  spells in the PDF only: ${report.spellsNotInPack.join(', ') || 'none'}`,
      `  stat blocks in the PDF only: ${report.statBlocksNotInPack.join(', ') || 'none'}`,
      `  monsters with another AC or HP: ${monsters.different.length} of ${monsters.compared}`,
      `  sentences not found: ${sentences.missing.length} of ${sentences.compared}`,
      '',
    ].join('\n'),
  );
}
