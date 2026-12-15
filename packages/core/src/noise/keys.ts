// Device and table keys are Ed25519; their Noise static keys are the X25519 (Montgomery) form.
// An Ed25519 key P and its negation -P give the same X25519 key, and whoever holds one can sign as the other, so
// every check on a device or table key compares the X25519 form.
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { isValidPublicKey, SEED_LENGTH } from '../crypto/ed25519.ts';
import { toBase64Url } from '../encoding/base64url.ts';
import { NoiseError } from './errors.ts';

export interface NoiseKeyPair {
  readonly secretKey: Uint8Array;
  readonly publicKey: Uint8Array;
}

export const X25519_KEY_LENGTH = 32;

export function x25519KeyPair(secretKey: Uint8Array): NoiseKeyPair {
  if (secretKey.length !== X25519_KEY_LENGTH) throw new NoiseError('bad-key', `an X25519 secret has ${X25519_KEY_LENGTH} bytes`);
  return { secretKey: secretKey.slice(), publicKey: x25519.getPublicKey(secretKey) };
}

/** The Noise static key pair of a device or table, from its Ed25519 seed. */
export function noiseKeyPairFromSeed(signingSeed: Uint8Array): NoiseKeyPair {
  if (signingSeed.length !== SEED_LENGTH) throw new NoiseError('bad-key', `a seed has ${SEED_LENGTH} bytes`);
  return x25519KeyPair(ed25519.utils.toMontgomerySecret(signingSeed));
}

/** The X25519 form of an Ed25519 public key; refuses keys that are malformed or of small order. */
export function noisePublicKey(signingPublicKey: Uint8Array): Uint8Array {
  if (!isValidPublicKey(signingPublicKey)) throw new NoiseError('bad-key', 'not a valid Ed25519 public key');
  return ed25519.utils.toMontgomery(signingPublicKey);
}

/** Constant-time equality of two X25519 public keys. */
export function sameKey(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** The identity of a device or table key for lookups (membership, admission, revocation): its X25519 form. */
export function deviceKeyId(signingPublicKey: Uint8Array): string {
  return toBase64Url(noisePublicKey(signingPublicKey));
}
