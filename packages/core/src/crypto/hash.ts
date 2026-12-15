import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { canonicalBytes } from '../encoding/json.ts';
import { labelled } from './domains.ts';

export function sha256(bytes: Uint8Array): Uint8Array {
  return nobleSha256(bytes);
}

/** SHA-256 of the canonical form of `value` under `label`: there is no unlabelled hash of an object. */
export function hashJson(label: string, value: unknown): Uint8Array {
  return sha256(labelled(label, canonicalBytes(value)));
}
