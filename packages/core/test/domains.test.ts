// Domain separation: every signature and every hash covers a label naming what the bytes are,
// so a signature or a hash made for one kind of object can never stand for another.
import { describe, expect, it } from 'vitest';
import {
  canonicalBytes,
  DOMAINS,
  fromBase64Url,
  hashFact,
  labelled,
  sha256,
  sign,
  signCommand,
  signFact,
  signingKeyFromSeed,
  signedBodyDomain,
  toBase64Url,
  utf8Encode,
  verify,
  verifyCommand,
  verifyEpoch,
  type UnsignedCommand,
  type UnsignedFact,
} from '../src/index.ts';
import { nonceOf } from './nonce.ts';

const device = signingKeyFromSeed(new Uint8Array(32).fill(1));
const table = signingKeyFromSeed(new Uint8Array(32).fill(2));
const dev = toBase64Url(device.publicKey);
const PREV = toBase64Url(new Uint8Array(32).fill(9));

const command: UnsignedCommand = {
  v: 1,
  id: { dev, nonce: nonceOf(1) },
  campaign: 'camp-1',
  type: 'applyDamage',
  args: { target: 'c1', amount: 5 },
  base: { epoch: 'E1', seq: 1 },
  at: '2026-12-15T20:00:00Z',
};

const start: UnsignedFact = {
  epoch: 'E1',
  seq: 1,
  prev: PREV,
  sv: 1,
  time: 1,
  kind: 'system',
  system: { type: 'epochStart', table: toBase64Url(table.publicKey), parent: null },
  status: 'accepted',
  effects: [],
};

describe('labels', () => {
  it('are the label in ASCII, a zero byte, then the data', () => {
    expect(labelled('twentide/x/1', Uint8Array.of(7, 8))).toEqual(Uint8Array.of(...utf8Encode('twentide/x/1'), 0, 7, 8));
  });

  it('are all distinct, and none is a prefix of another', () => {
    const all = [...Object.values(DOMAINS), ...['campaign', 'rotation', 'device', 'grant', 'lease', 'revocation'].map(signedBodyDomain)];
    expect(new Set(all).size).toBe(all.length);
    for (const a of all) for (const b of all) if (a !== b) expect(b.startsWith(a)).toBe(false);
  });

  it('refuses a label that is not plain lowercase ASCII', () => {
    for (const bad of ['', 'Twentide/x', 'twentide/x\u0000', 'twentide/é', 'twentide x']) expect(() => labelled(bad, new Uint8Array())).toThrow();
    expect(() => signedBodyDomain('Grant')).toThrow();
  });
});

describe('commands are signed under their label', () => {
  it('the signature covers the label and the canonical command', () => {
    const signed = signCommand(command, device.secretKey);
    expect(verify(fromBase64Url(signed.sig), labelled(DOMAINS.commandSig, canonicalBytes(command)), device.publicKey)).toBe(true);
  });

  it('a signature over the bare canonical bytes, without the label, is refused', () => {
    const bare = { ...command, sig: toBase64Url(sign(canonicalBytes(command), device.secretKey)) };
    expect(verifyCommand(bare)).toBe(false);
  });

  it('a signature made under another label is refused', () => {
    const other = { ...command, sig: toBase64Url(sign(labelled(DOMAINS.factSig, canonicalBytes(command)), device.secretKey)) };
    expect(verifyCommand(other)).toBe(false);
  });
});

describe('facts are hashed and signed under their labels', () => {
  it('the hash is SHA-256 of the labelled canonical fact', () => {
    expect(hashFact(start)).toBe(toBase64Url(sha256(labelled(DOMAINS.factHash, canonicalBytes(start)))));
    expect(hashFact(start)).not.toBe(toBase64Url(sha256(canonicalBytes(start))));
  });

  it('the table signs the labelled hash; a signature under another label breaks the chain', () => {
    const good = signFact(start, table.secretKey);
    expect(verifyEpoch([good], { prev: PREV }).ok).toBe(true);
    const hash = fromBase64Url(hashFact(start));
    const asCommand = { ...start, sig: toBase64Url(sign(labelled(DOMAINS.commandSig, hash), table.secretKey)) };
    expect(verifyEpoch([asCommand], { prev: PREV })).toMatchObject({ ok: false, at: 0, reason: 'sig' });
    const bare = { ...start, sig: toBase64Url(sign(hash, table.secretKey)) };
    expect(verifyEpoch([bare], { prev: PREV })).toMatchObject({ ok: false, at: 0, reason: 'sig' });
  });
});
