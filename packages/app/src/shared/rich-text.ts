// The markup of an entry's text (`**bold**`, `*italic*`, lists, tables, headings) as blocks to draw, never as HTML.

export interface Span {
  readonly text: string
  readonly bold: boolean
  readonly italic: boolean
}

export type Block =
  | { readonly kind: 'paragraph' | 'heading', readonly spans: readonly Span[] }
  | { readonly kind: 'list', readonly ordered: boolean, readonly items: readonly (readonly Span[])[] }
  | { readonly kind: 'table', readonly head: readonly (readonly Span[])[], readonly rows: readonly (readonly (readonly Span[])[])[] };

const MARKED = /(\*{1,3})(?=\S)(.+?)(?<=\S)\1/g;
const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^[-*•]\s+(.*)$/;
const NUMBERED = /^\d+[.)]\s+(.*)$/;
/** The line under a table's head. */
const RULE = /^\|?[\s:|-]*-[\s:|-]*$/;

export function readSpans(text: string): Span[] {
  const spans: Span[] = [];
  const plain = (part: string): void => {
    if (part !== '') spans.push({ text: part, bold: false, italic: false });
  };
  let at = 0;
  for (const m of text.matchAll(MARKED)) {
    plain(text.slice(at, m.index));
    const stars = m[1]?.length ?? 0;
    spans.push({ text: m[2] ?? '', bold: stars >= 2, italic: stars !== 2 });
    at = m.index + m[0].length;
  }
  plain(text.slice(at));
  return spans;
}

/** The lines of a text; one that starts in lower case goes on with the line before it. */
export const linesOf = (text: string): string[] =>
  text.replace(/([^\s|])[ \t]*\n[ \t]*(?=\p{Ll})/gu, '$1 ').split('\n').map((line) => line.trim()).filter((line) => line !== '');

const cells = (line: string): Span[][] => line.replace(/^\||\|$/g, '').split('|').map((cell) => readSpans(cell.trim()));

function readLine(line: string): Block {
  const heading = HEADING.exec(line)?.[1];
  if (heading !== undefined) return { kind: 'heading', spans: readSpans(heading) };
  const bullet = BULLET.exec(line)?.[1];
  const item = bullet ?? NUMBERED.exec(line)?.[1];
  if (item !== undefined) return { kind: 'list', ordered: bullet === undefined, items: [readSpans(item)] };
  return { kind: 'paragraph', spans: readSpans(line) };
}

/** A block added to those before it: an item goes on with the list above, a row with the table. */
function joined(blocks: readonly Block[], line: string): Block[] {
  const last = blocks.at(-1);
  if (line.startsWith('|')) {
    if (last?.kind !== 'table') return [...blocks, { kind: 'table', head: cells(line), rows: [] }];
    return RULE.test(line) ? [...blocks] : [...blocks.slice(0, -1), { ...last, rows: [...last.rows, cells(line)] }];
  }
  const block = readLine(line);
  if (block.kind === 'list' && last?.kind === 'list' && last.ordered === block.ordered) return [...blocks.slice(0, -1), { ...last, items: [...last.items, ...block.items] }];
  return [...blocks, block];
}

export const readBlocks = (text: string): Block[] => linesOf(text).reduce<Block[]>(joined, []);
