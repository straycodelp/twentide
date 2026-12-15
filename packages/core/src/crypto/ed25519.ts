// Ed25519. Keys come from a 32-byte seed supplied by the caller: core has no randomness of its own,
// so the table stays deterministic and each platform brings its random source.
//
// Verification is strict (RFC 8032, not ZIP-215), and refuses public keys of small order or with a torsion
// component. Such keys are never generated honestly; refusing them means one signature verifies for exactly one
// message and key, which the hash chain and the signed facts rely on.
import { ed25519 } from '@noble/curves/ed25519.js';
import { EncodingError } from '../errors.ts';

export const SEED_LENGTH = 32;
export const PUBLIC_KEY_LENGTH = 32;
export const SIGNATURE_LENGTH = 64;

export interface SigningKeyPair {
  /** The 32-byte seed: the secret to store. */
  readonly secretKey: Uint8Array;
  readonly publicKey: Uint8Array;
}

export function signingKeyFromSeed(seed: Uint8Array): SigningKeyPair {
  if (seed.length !== SEED_LENGTH) throw new EncodingError('bad-key', `a seed has ${SEED_LENGTH} bytes, got ${seed.length}`);
  return { secretKey: seed.slice(), publicKey: ed25519.getPublicKey(seed) };
}

export function sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (secretKey.length !== SEED_LENGTH) throw new EncodingError('bad-key', `a secret key has ${SEED_LENGTH} bytes`);
  return ed25519.sign(message, secretKey);
}

/** True when `publicKey` is a canonical point of the prime-order subgroup, as every honest key is. */
export function isValidPublicKey(publicKey: Uint8Array): boolean {
  if (publicKey.length !== PUBLIC_KEY_LENGTH) return false;
  try {
    const point = ed25519.Point.fromBytes(publicKey, false);
    return !point.isSmallOrder() && point.isTorsionFree();
  } catch {
    return false;
  }
}

/** Strict verification; false for any malformed input, never throws. */
export function verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  if (signature.length !== SIGNATURE_LENGTH || !isValidPublicKey(publicKey)) return false;
  try {
    return ed25519.verify(signature, message, publicKey, { zip215: false });
  } catch {
    return false;
  }
}
