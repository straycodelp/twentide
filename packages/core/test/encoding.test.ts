// Encoding: canonical JSON (RFC 8785), UTF-8 and base64url without padding.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalBytes, canonicalJson, EncodingError, fromBase64Url, toBase64Url, utf8Decode, utf8Encode } from '../src/index.ts';

const vectors = new URL('./vectors/jcs/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, vectors), 'utf8');
const fromBits = (hex: string) => new DataView(BigUint64Array.of(BigInt('0x' + hex)).buffer).getFloat64(0, true);

describe('canonical JSON: RFC 8785 reference test data', () => {
  for (const name of readdirSync(new URL('input/', vectors))) {
    it(name, () => {
      const input: unknown = JSON.parse(read(`input/${name}`));
      expect(canonicalJson(input)).toBe(read(`output/${name}`).replace(/\n$/, ''));
    });
  }
});

describe('canonical JSON: RFC 8785 appendix B numbers', () => {
  const rows = read('numbers.csv').trim().split('\n').map((line) => line.split(','));
  for (const [bits = '', expected = ''] of rows) {
    it(`${bits} -> ${expected || 'refused'}`, () => {
      const value = fromBits(bits);
      if (expected === '') expect(() => canonicalJson(value)).toThrow(EncodingError);
      else expect(canonicalJson(value)).toBe(expected);
    });
  }
});

describe('canonical JSON: refuses what is not plain JSON', () => {
  // The reference library follows JSON.stringify and silently drops or converts these. A signed format must not.
  const cases: [string, unknown][] = [
    ['undefined at the top', undefined],
    ['an undefined property', { a: 1, b: undefined }],
    ['an undefined array element', [1, undefined]],
    ['a hole in an array', [1, , 3]], // oxlint-disable-line no-sparse-arrays
    ['a function', { f: () => 1 }],
    ['a symbol value', { s: Symbol('x') }],
    ['a symbol key', { [Symbol('x')]: 1 }],
    ['a bigint', { n: 1n }],
    ['NaN', { n: Number.NaN }],
    ['Infinity', { n: Number.POSITIVE_INFINITY }],
    ['a Date (toJSON)', { d: new Date(0) }],
    ['an object with toJSON', { o: { toJSON: () => 'x' } }],
    ['a boxed string', { s: new String('x') }], // oxlint-disable-line no-new-wrappers
    ['a Map', { m: new Map() }],
    ['a class instance', { c: new (class Point { x = 1 })() }],
    ['a Uint8Array', { b: new Uint8Array(2) }],
    ['a lone high surrogate in a value', { s: 'a\uD800b' }],
    ['a lone low surrogate in a key', { ['\uDC00']: 1 }],
  ];
  for (const [name, value] of cases) {
    it(name, () => expect(() => canonicalJson(value)).toThrow(EncodingError));
  }

  it('a cycle', () => {
    const a: Record<string, unknown> = {};
    a['self'] = a;
    expect(() => canonicalJson(a)).toThrow(EncodingError);
  });

  it('nesting deeper than the limit', () => {
    let deep: unknown = 0;
    for (let i = 0; i < 200; i++) deep = [deep];
    expect(() => canonicalJson(deep)).toThrow(EncodingError);
  });

  it('accepts the same object twice when it is not a cycle', () => {
    const shared = { x: 1 };
    expect(canonicalJson({ a: shared, b: shared })).toBe('{"a":{"x":1},"b":{"x":1}}');
  });

  it('accepts objects without a prototype', () => {
    const bare = Object.assign(Object.create(null) as object, { b: 2, a: 1 });
    expect(canonicalJson(bare)).toBe('{"a":1,"b":2}');
  });

  it('sorts keys by UTF-16 code units, not by code points', () => {
    // U+1F600 is D83D DE00 in UTF-16, so it sorts before U+FB01 although its code point is larger.
    expect(canonicalJson({ 'ﬁ': 1, '\u{1F600}': 2 })).toBe('{"\u{1F600}":2,"ﬁ":1}');
  });
});

describe('canonicalBytes', () => {
  it('is the UTF-8 of the canonical text', () => {
    const value = { b: 'é', a: [1, '😀'] };
    expect(canonicalBytes(value)).toEqual(new TextEncoder().encode(canonicalJson(value)));
  });
});

describe('UTF-8', () => {
  const samples = ['', 'abc', 'é', '€', '😀', 'a\u0000b', '￿', '\u{10FFFF}', 'mixed é € 😀 text'];
  it('encodes like TextEncoder', () => {
    for (const s of samples) expect(utf8Encode(s)).toEqual(new TextEncoder().encode(s));
  });
  it('decodes like a fatal TextDecoder', () => {
    for (const s of samples) expect(utf8Decode(new TextEncoder().encode(s))).toBe(s);
  });
  it('refuses to encode lone surrogates', () => {
    expect(() => utf8Encode('\uD800')).toThrow(EncodingError);
    expect(() => utf8Encode('x\uDFFFy')).toThrow(EncodingError);
  });
  it('refuses invalid byte sequences', () => {
    const bad = [
      [0x80], // continuation without a lead
      [0xc0, 0x80], // overlong NUL
      [0xe0, 0x80, 0x80], // overlong
      [0xed, 0xa0, 0x80], // encoded surrogate
      [0xf4, 0x90, 0x80, 0x80], // above U+10FFFF
      [0xe2, 0x82], // truncated
      [0xff],
    ];
    for (const bytes of bad) expect(() => utf8Decode(Uint8Array.from(bytes)), bytes.join(',')).toThrow(EncodingError);
  });
  it('round-trips random strings', () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
    for (let n = 0; n < 500; n++) {
      let s = '';
      for (let i = next() % 20; i > 0; i--) {
        const cp = next() % 0x110000;
        if (cp >= 0xd800 && cp <= 0xdfff) continue;
        s += String.fromCodePoint(cp);
      }
      expect(utf8Decode(utf8Encode(s))).toBe(s);
      expect(utf8Encode(s)).toEqual(new TextEncoder().encode(s));
    }
  });
});

describe('base64url without padding', () => {
  // RFC 4648 section 10, in the URL alphabet with the padding removed.
  const rfc: [string, string][] = [
    ['', ''], ['f', 'Zg'], ['fo', 'Zm8'], ['foo', 'Zm9v'], ['foob', 'Zm9vYg'], ['fooba', 'Zm9vYmE'], ['foobar', 'Zm9vYmFy'],
  ];
  for (const [text, encoded] of rfc) {
    it(`"${text}"`, () => {
      expect(toBase64Url(new TextEncoder().encode(text))).toBe(encoded);
      expect(new TextDecoder().decode(fromBase64Url(encoded))).toBe(text);
    });
  }
  it('uses - and _ instead of + and /', () => {
    expect(toBase64Url(Uint8Array.of(0xfb, 0xff, 0xbf))).toBe('-_-_');
  });
  it('refuses padding, the standard alphabet, spaces and impossible lengths', () => {
    for (const bad of ['Zg==', 'Zm8=', '+/+/', 'Zm 9v', 'Z', 'Zm9vY']) {
      expect(() => fromBase64Url(bad), bad).toThrow(EncodingError);
    }
  });
  it('refuses non-zero trailing bits, so each byte string has one encoding', () => {
    expect(() => fromBase64Url('Zh')).toThrow(EncodingError); // 'Zg' is the only encoding of "f"
  });
});
