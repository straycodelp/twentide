// Compares the pack with the text of an official SRD PDF. Pure: the lines of the PDF are read elsewhere.
import type { Lang } from '@twentide/core/packs';

export interface PdfLine {
  readonly size: number;
  readonly font: string;
  readonly text: string;
}

export interface CheckedEntry {
  readonly id: string;
  readonly kind: string;
  readonly text: Readonly<Record<string, string>>;
  readonly data?: { readonly armorClass?: readonly { readonly value: number }[]; readonly hitPoints?: number };
}

export interface Report {
  readonly namesNotInPdf: readonly string[];
  readonly spellsNotInPack: readonly string[];
  readonly statBlocksNotInPack: readonly string[];
  readonly monsters: { readonly compared: number; readonly different: readonly { id: string; pack: string; pdf: string }[] };
  readonly sentences: { readonly compared: number; readonly missing: readonly { id: string; text: string }[] };
}

const LABELS = {
  en: { castingTime: 'casting time', armorClass: 'ac', hitPoints: 'hp' },
  it: { castingTime: 'tempo di lancio', armorClass: 'ca', hitPoints: 'pf' },
} as const satisfies Partial<Record<Lang, object>>;

export type CheckedLang = keyof typeof LABELS;

/** Page headers and footers, the only lines of this size that are not small capitals. */
const FOOTER_SIZE = 11;
const STAT_BLOCK_TITLE = 15;
const ENTRY_TITLE = 12;
/** Shorter pieces match by chance or are list items, so they say nothing. */
const MIN_SENTENCE = 40;
/** How many lines after a stat block's title hold its armor class and hit points. */
const STAT_HEADER_LINES = 7;

export const normalise = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[−–—]/g, '-')
    .replace(/[­*_#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Without spaces and hyphens, so that a word split across two lines still matches. */
const squash = (text: string): string => normalise(text).replace(/[\s-]/g, '');

const isFooter = (line: PdfLine): boolean => line.size === FOOTER_SIZE && !line.font.includes('SC700');
const isTitle = (line: PdfLine, size: number): boolean => line.size === size && line.font.endsWith('SemiBold');

function spellTitles(lines: readonly PdfLine[], lang: CheckedLang): string[] {
  return lines.flatMap((line, at) => {
    // The bold line of a spell's block, not a sentence of the rules that begins with the same words.
    if (!line.font.endsWith('SemiBold') || !normalise(line.text).startsWith(LABELS[lang].castingTime)) return [];
    const title = lines.slice(0, at).findLast((l) => isTitle(l, ENTRY_TITLE));
    return title ? [title.text] : [];
  });
}

function statBlocks(lines: readonly PdfLine[]): Map<string, { title: string; header: string[] }> {
  return new Map(
    lines.flatMap((line, at) => {
      if (!isTitle(line, STAT_BLOCK_TITLE)) return [];
      const header = lines.slice(at + 1, at + 1 + STAT_HEADER_LINES).map((l) => normalise(l.text));
      return [[normalise(line.text), { title: line.text, header }] as const];
    }),
  );
}

function numberAfter(header: readonly string[], label: string): number | undefined {
  const pattern = new RegExp(`^${label} (\\d+)`);
  const found = header.map((line) => pattern.exec(line)).find((match) => match !== null);
  return found ? Number(found[1]) : undefined;
}

function compareMonsters(monsters: readonly CheckedEntry[], blocks: ReturnType<typeof statBlocks>, lang: CheckedLang): Report['monsters'] {
  const compared = monsters.flatMap((monster) => {
    const header = blocks.get(normalise(monster.text['name'] ?? ''))?.header ?? [];
    const armorClass = numberAfter(header, LABELS[lang].armorClass);
    const hitPoints = numberAfter(header, LABELS[lang].hitPoints);
    if (armorClass === undefined || hitPoints === undefined) return [];
    const pack = `${monster.data?.armorClass?.[0]?.value}/${monster.data?.hitPoints}`;
    return [{ id: monster.id, pack, pdf: `${armorClass}/${hitPoints}` }];
  });
  return { compared: compared.length, different: compared.filter((m) => m.pack !== m.pdf) };
}

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n/)
    .filter((s) => s.length > MIN_SENTENCE && !s.trimStart().startsWith('|'));

function compareSentences(entries: readonly CheckedEntry[], full: string): Report['sentences'] {
  const all = entries.flatMap(({ id, text }) =>
    Object.entries(text).flatMap(([key, value]) => (key === 'name' ? [] : sentencesOf(value).map((s) => ({ id, text: s })))),
  );
  return { compared: all.length, missing: all.filter((s) => !full.includes(squash(s.text))) };
}

export function comparePack(entries: readonly CheckedEntry[], pdf: readonly PdfLine[], lang: CheckedLang): Report {
  const lines = pdf.filter((line) => !isFooter(line));
  const full = squash(lines.map((line) => line.text).join(' '));
  const namesOf = (kind: string) => new Set(entries.filter((e) => e.kind === kind).map((e) => normalise(e.text['name'] ?? '')));
  const spells = namesOf('spell');
  const monsters = namesOf('monster');
  const blocks = statBlocks(lines);
  return {
    namesNotInPdf: entries.filter((e) => !full.includes(squash(e.text['name'] ?? ''))).map((e) => e.id),
    spellsNotInPack: [...new Set(spellTitles(lines, lang))].filter((title) => !spells.has(normalise(title))),
    statBlocksNotInPack: [...blocks].filter(([name]) => !monsters.has(name)).map(([, block]) => block.title),
    monsters: compareMonsters(entries.filter((e) => e.kind === 'monster'), blocks, lang),
    sentences: compareSentences(entries, full),
  };
}
