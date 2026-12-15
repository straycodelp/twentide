import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { canonicalBytes } from '../encoding/json.ts';

export function sha256(bytes: Uint8Array): Uint8Array {
  return nobleSha256(bytes);
}

/** SHA-256 of the canonical form of `value`. */
export function hashJson(value: unknown): Uint8Array {
  return sha256(canonicalBytes(value));
}
