// Hashes and signatures: SHA-256 and Ed25519 with strict verification.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EncodingError,
  hashJson,
  labelled,
  sha256,
  sign,
  signingKeyFromSeed,
  utf8Encode,
  verify,
} from '../src/index.ts';

const hex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('SHA-256', () => {
  it('FIPS 180-2 "abc"', () => {
    expect(toHex(sha256(utf8Encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('empty input', () => {
    expect(toHex(sha256(new Uint8Array()))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('hashJson hashes the labelled canonical bytes, so key order does not matter', () => {
    const label = 'twentide/test/hash/1';
    expect(hashJson(label, { b: 1, a: [true, null] })).toEqual(sha256(labelled(label, utf8Encode('{"a":[true,null],"b":1}'))));
    expect(hashJson(label, { a: [true, null], b: 1 })).toEqual(hashJson(label, { b: 1, a: [true, null] }));
    expect(hashJson(label, { a: 1 })).not.toEqual(hashJson('twentide/other/hash/1', { a: 1 }));
  });
});

describe('Ed25519: RFC 8032 section 7.1', () => {
  const { tests } = JSON.parse(readFileSync(new URL('./vectors/rfc8032-ed25519.json', import.meta.url), 'utf8')) as {
    tests: { name: string; secretKey: string; publicKey: string; message: string; signature: string }[];
  };
  for (const t of tests) {
    it(t.name, () => {
      const key = signingKeyFromSeed(hex(t.secretKey));
      expect(toHex(key.publicKey)).toBe(t.publicKey);
      expect(toHex(sign(hex(t.message), key.secretKey))).toBe(t.signature);
      expect(verify(hex(t.signature), hex(t.message), hex(t.publicKey))).toBe(true);
    });
  }
});

describe('Ed25519: verification is strict and never throws', () => {
  const key = signingKeyFromSeed(new Uint8Array(32).fill(7));
  const message = utf8Encode('twentide');
  const signature = sign(message, key.secretKey);

  it('accepts its own signature', () => {
    expect(verify(signature, message, key.publicKey)).toBe(true);
  });

  it('refuses another message, another key, a changed signature', () => {
    expect(verify(signature, utf8Encode('twentide!'), key.publicKey)).toBe(false);
    expect(verify(signature, message, signingKeyFromSeed(new Uint8Array(32).fill(8)).publicKey)).toBe(false);
    for (let i = 0; i < 64; i++) {
      const bad = signature.slice();
      bad[i] = (bad[i] ?? 0) ^ 1;
      expect(verify(bad, message, key.publicKey), `byte ${i}`).toBe(false);
    }
  });

  it('refuses a malleated signature (S + L), so each message has one valid signature per key', () => {
    const L = 2n ** 252n + 27742317777372353535851937790883648493n;
    const sBytes = signature.slice(32);
    let s = 0n;
    for (let i = 31; i >= 0; i--) s = (s << 8n) | BigInt(sBytes[i] ?? 0);
    let t = s + L;
    const malleated = signature.slice();
    for (let i = 0; i < 32; i++) { malleated[32 + i] = Number(t & 0xffn); t >>= 8n; }
    expect(verify(malleated, message, key.publicKey)).toBe(false);
  });

  it('refuses a small-order public key with a signature valid for every message', () => {
    // A = identity, R = identity, S = 0 satisfies the verification equation for any message.
    const identity = new Uint8Array(32);
    identity[0] = 1;
    const universal = new Uint8Array(64);
    universal[0] = 1;
    expect(verify(universal, message, identity)).toBe(false);
    expect(verify(universal, utf8Encode('anything else'), identity)).toBe(false);
  });

  it('refuses keys and signatures of the wrong length without throwing', () => {
    expect(verify(signature.slice(1), message, key.publicKey)).toBe(false);
    expect(verify(signature, message, key.publicKey.slice(1))).toBe(false);
    expect(verify(new Uint8Array(64), message, new Uint8Array(32))).toBe(false);
  });

  it('needs a 32-byte seed from the caller: core has no randomness of its own', () => {
    expect(() => signingKeyFromSeed(new Uint8Array(31))).toThrow(EncodingError);
  });
});
