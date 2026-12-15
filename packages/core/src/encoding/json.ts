// Canonical JSON (RFC 8785) for everything signed or hashed. The serialisation is the reference
// `canonicalize` package; before it runs, the value is checked to be plain JSON. The package follows
// JSON.stringify, which silently drops `undefined`, calls `toJSON` and turns a Date into a string: for a signed
// format those are bugs to report, not to paper over.
import canonicalize from 'canonicalize';
import { EncodingError } from '../errors.ts';
import { loneSurrogateAt, utf8Encode } from './utf8.ts';

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** Deeper values are refused: nothing we sign nests this far, and it bounds the recursion. */
export const MAX_JSON_DEPTH = 64;

const fail = (path: string, why: string): never => {
  throw new EncodingError('not-json', `${path || '(root)'}: ${why}`);
};

function checkString(text: string, path: string): void {
  if (loneSurrogateAt(text) >= 0) fail(path, 'string with a lone surrogate');
}

function checkValue(value: unknown, path: string, depth: number, open: Set<object>): void {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(path, `number ${value} has no JSON form`);
    return;
  }
  if (typeof value === 'string') return checkString(value, path);
  if (typeof value !== 'object') return fail(path, `${typeof value} is not JSON`);
  if (depth >= MAX_JSON_DEPTH) fail(path, `nested deeper than ${MAX_JSON_DEPTH}`);
  if (open.has(value)) fail(path, 'cycle');
  open.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!(i in value)) fail(`${path}[${i}]`, 'hole in array');
      checkValue(value[i], `${path}[${i}]`, depth + 1, open);
    }
  } else {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) fail(path, 'not a plain object');
    if (Object.getOwnPropertySymbols(value).length > 0) fail(path, 'symbol key');
    for (const [key, child] of Object.entries(value)) {
      checkString(key, `${path}.${key}`);
      if (child === undefined) fail(`${path}.${key}`, 'undefined is not JSON');
      checkValue(child, `${path}.${key}`, depth + 1, open);
    }
  }
  open.delete(value);
}

/** Throws EncodingError unless `value` is plain JSON: the type guard the rest of core relies on. */
export function assertJson(value: unknown): asserts value is Json {
  checkValue(value, '', 0, new Set());
}

/** The RFC 8785 text of `value`. */
export function canonicalJson(value: unknown): string {
  assertJson(value);
  const text = canonicalize(value);
  if (text === undefined) fail('', 'no JSON form');
  return text as string;
}

/** The UTF-8 bytes of the RFC 8785 text: what is hashed and signed. */
export function canonicalBytes(value: unknown): Uint8Array {
  return utf8Encode(canonicalJson(value));
}
