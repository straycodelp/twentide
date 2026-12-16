// The recovery code and the person root it regenerates.
// 16 random bytes and one check byte, in Crockford base32: 28 characters shown in seven groups of four.
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base32crockford } from '@scure/base';
import { DOMAINS, labelled } from '../crypto/domains.ts';
import { SEED_LENGTH, signingKeyFromSeed, type SigningKeyPair } from '../crypto/ed25519.ts';

export const RECOVERY_BYTES = 16;
const GROUP = 4;

const checkByte = (secret: Uint8Array): number => sha256(labelled(DOMAINS.recoveryCheck, secret))[0] as number;

/** The code to show the DM once, from fresh random bytes. */
export function recoveryCode(secret: Uint8Array): string {
  if (secret.length !== RECOVERY_BYTES) throw new RangeError(`a recovery code holds ${RECOVERY_BYTES} bytes`);
  const bytes = new Uint8Array(RECOVERY_BYTES + 1);
  bytes.set(secret);
  bytes[RECOVERY_BYTES] = checkByte(secret);
  const text = base32crockford.encode(bytes);
  return text.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join('-') ?? text;
}

/** The secret of a typed code, or null when it is mistyped. Case, spaces and dashes do not matter. */
export function parseRecoveryCode(typed: string): Uint8Array | null {
  const text = typed.replace(/[\s-]/g, '').toUpperCase();
  let bytes: Uint8Array;
  try {
    bytes = base32crockford.decode(text);
  } catch {
    return null;
  }
  if (bytes.length !== RECOVERY_BYTES + 1) return null;
  const secret = bytes.slice(0, RECOVERY_BYTES);
  return bytes[RECOVERY_BYTES] === checkByte(secret) ? secret : null;
}

/** The person root of a recovery code. Never stored: derive it, use it, let it go. */
export function personRoot(secret: Uint8Array): SigningKeyPair {
  if (secret.length !== RECOVERY_BYTES) throw new RangeError(`a recovery code holds ${RECOVERY_BYTES} bytes`);
  return signingKeyFromSeed(hkdf(sha256, secret, undefined, labelled(DOMAINS.personRoot, new Uint8Array(0)), SEED_LENGTH));
}
