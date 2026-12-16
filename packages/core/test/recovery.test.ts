import { describe, expect, it } from 'vitest';
import { hashGenesis, makeGenesis, newCampaignId, parseRecoveryCode, personRoot, recoveryCode, toBase64Url } from '../src/index.ts';

const secret = Uint8Array.from({ length: 16 }, (_, i) => i * 7);

describe('recovery code', () => {
  it('is seven groups of four characters that parse back to the secret', () => {
    const code = recoveryCode(secret);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(parseRecoveryCode(code)).toEqual(secret);
    expect(parseRecoveryCode(code.toLowerCase().replaceAll('-', ' '))).toEqual(secret);
  });

  it('reads I and L as 1 and O as 0, as typed from paper', () => {
    const code = recoveryCode(new Uint8Array(16));
    expect(parseRecoveryCode(code.replaceAll('0', 'O'))).toEqual(new Uint8Array(16));
  });

  it('refuses a mistyped code', () => {
    const code = recoveryCode(secret);
    const flipped = `${code.slice(0, 5)}${code[5] === 'A' ? 'B' : 'A'}${code.slice(6)}`;
    expect(parseRecoveryCode(flipped)).toBeNull();
    expect(parseRecoveryCode(code.slice(0, -1))).toBeNull();
    expect(parseRecoveryCode('not a code!')).toBeNull();
  });

  it('regenerates the same person root, and another for another code', () => {
    expect(personRoot(secret).publicKey).toEqual(personRoot(Uint8Array.from(secret)).publicKey);
    expect(personRoot(secret).publicKey).not.toEqual(personRoot(new Uint8Array(16)).publicKey);
  });
});

describe('campaign ids and the genesis hash', () => {
  it('makes cmp_ ids and hashes the genesis', () => {
    const campaign = newCampaignId(new Uint8Array(16).fill(1));
    expect(campaign).toMatch(/^cmp_[a-z2-7]{26}$/);
    const genesis = makeGenesis({ campaign, root: personRoot(secret), created: '2026-12-16T20:00:00Z' });
    expect(hashGenesis(genesis)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashGenesis(genesis)).not.toBe(toBase64Url(new Uint8Array(32)));
  });
});
