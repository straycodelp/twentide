// UTF-8 without TextEncoder or TextDecoder: they are Web APIs, missing from a bare JavaScript engine such as
// Android's. Both directions are strict: lone surrogates, overlong forms, encoded surrogates and code
// points above U+10FFFF are refused, so one string has exactly one byte form.
import { EncodingError } from '../errors.ts';

const isHigh = (u: number): boolean => u >= 0xd800 && u <= 0xdbff;
const isLow = (u: number): boolean => u >= 0xdc00 && u <= 0xdfff;

/** Index of the first lone surrogate in `text`, or -1 when the string is well formed. */
export function loneSurrogateAt(text: string): number {
  for (let i = 0; i < text.length; i++) {
    const u = text.charCodeAt(i);
    if (isHigh(u) && isLow(text.charCodeAt(i + 1))) i++;
    else if (isHigh(u) || isLow(u)) return i;
  }
  return -1;
}

export function utf8Encode(text: string): Uint8Array {
  const bad = loneSurrogateAt(text);
  if (bad >= 0) throw new EncodingError('bad-utf8', `lone surrogate at index ${bad}`);
  const out: number[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.from(out);
}

// For each lead byte: how many continuation bytes follow, and the smallest code point that length may encode.
function leadInfo(lead: number): [extra: number, min: number] | null {
  if (lead < 0x80) return [0, 0];
  if (lead >= 0xc2 && lead <= 0xdf) return [1, 0x80];
  if (lead >= 0xe0 && lead <= 0xef) return [2, 0x800];
  if (lead >= 0xf0 && lead <= 0xf4) return [3, 0x10000];
  return null;
}

export function utf8Decode(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i] ?? 0;
    const info = leadInfo(lead);
    if (!info) throw new EncodingError('bad-utf8', `invalid lead byte at ${i}`);
    const [extra, min] = info;
    let cp = extra === 0 ? lead : lead & (0x3f >> extra);
    for (let k = 1; k <= extra; k++) {
      const next = bytes[i + k];
      if (next === undefined || (next & 0xc0) !== 0x80) {
        throw new EncodingError('bad-utf8', `truncated or bad continuation at ${i + k}`);
      }
      cp = (cp << 6) | (next & 0x3f);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      throw new EncodingError('bad-utf8', `invalid code point at ${i}`);
    }
    text += String.fromCodePoint(cp);
    i += extra + 1;
  }
  return text;
}
