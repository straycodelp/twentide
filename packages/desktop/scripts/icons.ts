// Draws assets/icon.ico and assets/icon.png from the two drawings beside them. Run by hand when a drawing changes:
// it needs an installed Edge or Chrome, and what it writes is committed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';

const ASSETS = join(import.meta.dirname, '../assets');
/** Up to this size the plain drawing is used: the die's edges would blur. */
const PLAIN_UP_TO = 32;
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256] as const;
const PNG_SIZE = 256;
const HEADER = 40;

interface Drawn {
  readonly size: number
  readonly png: Buffer
  /** Red, green, blue, alpha, from the top row. */
  readonly pixels: Uint8Array
}

async function draw(page: Page, size: number): Promise<Drawn> {
  const svg = readFileSync(join(ASSETS, size <= PLAIN_UP_TO ? 'icon-small.svg' : 'icon.svg'), 'utf8');
  const { png, pixels } = await page.evaluate(async ([source, side]) => {
    const image = new Image(side, side);
    // A width and a height of its own, or the browser draws it at its default size and scales the result.
    image.src = `data:image/svg+xml,${encodeURIComponent(source.replace('<svg ', `<svg width="${side}" height="${side}" `))}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(image, 0, 0, side, side);
    return { png: canvas.toDataURL('image/png').split(',')[1] ?? '', pixels: [...context.getImageData(0, 0, side, side).data] };
  }, [svg, size] as const);
  return { size, png: Buffer.from(png, 'base64'), pixels: Uint8Array.from(pixels) };
}

/** An image as an icon holds it below 256 px: a bitmap from the bottom row, then a mask left empty for the alpha to rule. */
function bitmap({ size, pixels }: Drawn): Buffer {
  const maskRow = Math.ceil(size / 32) * 4;
  const out = Buffer.alloc(HEADER + size * size * 4 + maskRow * size);
  out.writeUInt32LE(HEADER, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray((y * size + x) * 4);
      out.set([b, g, r, a], HEADER + ((size - 1 - y) * size + x) * 4);
    }
  }
  return out;
}

function ico(images: readonly Drawn[]): Buffer {
  const bodies = images.map((image) => (image.size >= 256 ? image.png : bitmap(image)));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size }, i) => {
    const at = 6 + 16 * i;
    const length = bodies[i]?.length ?? 0;
    // 0 stands for 256.
    head.writeUInt8(size % 256, at);
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += length;
  });
  return Buffer.concat([head, ...bodies]);
}

const browser = await chromium.launch({ channel: process.env['BROWSER_CHANNEL'] ?? 'msedge' });
try {
  const page = await browser.newPage();
  const images: Drawn[] = [];
  for (const size of SIZES) images.push(await draw(page, size));
  writeFileSync(join(ASSETS, 'icon.ico'), ico(images));
  const large = images.find(({ size }) => size === PNG_SIZE);
  if (large) writeFileSync(join(ASSETS, 'icon.png'), large.png);
} finally {
  await browser.close();
}
