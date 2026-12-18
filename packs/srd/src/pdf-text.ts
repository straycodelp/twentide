// The lines of a PDF with their size and font, in the order the file draws them.
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PdfLine } from './pdf-check.ts';

interface Piece {
  str: string;
  height: number;
  fontName: string;
  hasEOL: boolean;
  transform: number[];
}

/** Pieces on the same baseline and in the same size are one line; the font is that of the first. */
function linesOf(pieces: readonly Piece[], fontOf: (id: string) => string): PdfLine[] {
  const lines: PdfLine[] = [];
  let open: { y: number; size: number; font: string; text: string } | undefined;
  const close = (): void => {
    if (open && open.text.trim() !== '') lines.push({ size: open.size, font: open.font, text: open.text.trim() });
    open = undefined;
  };
  for (const piece of pieces) {
    const y = piece.transform[5] ?? 0;
    const blank = piece.str.trim() === '';
    const size = Math.round(piece.height * 10) / 10;
    if (open && !blank && (Math.abs(open.y - y) > 2 || open.size !== size)) close();
    if (open) open.text += piece.str;
    else if (!blank) open = { y, size, font: fontOf(piece.fontName), text: piece.str };
    if (piece.hasEOL) close();
  }
  close();
  return lines;
}

export async function readPdfLines(file: URL): Promise<PdfLine[]> {
  const task = getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0, fontExtraProperties: true });
  const pdf = await task.promise;
  const lines: PdfLine[] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    // Fonts get their real names only once the page's operators have been read.
    await page.getOperatorList();
    const { items } = await page.getTextContent();
    // A font that is only a system fallback has no name; no line we look for is set in one.
    const fontOf = (id: string): string =>
      (page.commonObjs.has(id) ? ((page.commonObjs.get(id) as { name?: string } | null)?.name ?? '') : '').replace(/^.*\+/, '');
    lines.push(...linesOf(items.filter((item) => 'str' in item) as Piece[], fontOf));
  }
  await task.destroy();
  return lines;
}
