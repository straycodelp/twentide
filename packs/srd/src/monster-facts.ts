// What the SRD's stat blocks say of a monster that the vendor's data do not: its initiative and how many legendary actions
// it can use. Pure: the lines of the PDF are read elsewhere, and the result is committed in `monster-facts.json`.
import { normalise, type PdfLine } from './pdf-check.ts';

export interface MonsterFacts {
  readonly initiative?: { readonly bonus: number; readonly score: number };
  readonly legendaryUses?: { readonly uses: number; readonly inLair?: number };
}

const STAT_BLOCK_TITLE = 15;
const MINUS = /[−–—]/g;
const INITIATIVE = /Initiative ([+−–-]\d+) \((\d+)\)/;
const LEGENDARY = /Legendary Action Uses: (\d+)(?: \((\d+) in Lair\))?\./;

const isTitle = (line: PdfLine): boolean => line.size >= STAT_BLOCK_TITLE && line.font.endsWith('SemiBold');

/** The facts of every stat block, by the normalised title; a fact the block does not state is absent, never zero. */
export function monsterFacts(lines: readonly PdfLine[]): Map<string, MonsterFacts> {
  const facts = new Map<string, MonsterFacts>();
  let current: { name: string; facts: { -readonly [K in keyof MonsterFacts]: MonsterFacts[K] } } | undefined;
  for (const line of lines) {
    if (isTitle(line)) {
      current = line.size === STAT_BLOCK_TITLE ? { name: normalise(line.text), facts: {} } : undefined;
      if (current) facts.set(current.name, current.facts);
      continue;
    }
    if (!current) continue;
    const initiative = INITIATIVE.exec(line.text);
    if (initiative && line.font.includes('Bold') && current.facts.initiative === undefined) {
      current.facts.initiative = { bonus: Number((initiative[1] ?? '').replace(MINUS, '-')), score: Number(initiative[2]) };
    }
    const legendary = LEGENDARY.exec(line.text);
    if (legendary && current.facts.legendaryUses === undefined) {
      current.facts.legendaryUses = {
        uses: Number(legendary[1]),
        ...(legendary[2] === undefined ? {} : { inLair: Number(legendary[2]) }),
      };
    }
  }
  return facts;
}
