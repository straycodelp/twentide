// Keys of the trust model, compared in their X25519 form.
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { DOMAINS, labelled } from '../crypto/domains.ts';
import { SEED_LENGTH, signingKeyFromSeed, type SigningKeyPair } from '../crypto/ed25519.ts';
import { fromBase64Url } from '../encoding/base64url.ts';
import { utf8Encode } from '../encoding/utf8.ts';
import type { CampaignId, Key } from '../log/types.ts';
import { deviceKeyId } from '../noise/keys.ts';

/**
 * The campaign authority of a counter, derived from the DM's person root: counter 0 at creation, and the
 * next one at each rotation. Only someone with the recovery code can derive it.
 */
export function deriveAuthority(rootSeed: Uint8Array, campaign: CampaignId, counter: number): SigningKeyPair {
  if (rootSeed.length !== SEED_LENGTH) throw new RangeError(`a root seed has ${SEED_LENGTH} bytes`);
  if (!Number.isSafeInteger(counter) || counter < 0 || counter > 0xffffffff) throw new RangeError('a counter fits 32 bits');
  const counterBytes = new Uint8Array(4);
  new DataView(counterBytes.buffer).setUint32(0, counter);
  const campaignBytes = utf8Encode(campaign);
  const info = new Uint8Array(campaignBytes.length + 1 + 4);
  info.set(campaignBytes);
  info.set(counterBytes, campaignBytes.length + 1);
  return signingKeyFromSeed(hkdf(sha256, rootSeed, undefined, labelled(DOMAINS.authority, info), SEED_LENGTH));
}

const KEY_IDS_KEPT = 4096;
/** Converting a key checks its point on the curve, which is slow; the answer never changes. */
const keyIds = new Map<Key, string | null>();

/** The X25519 identity of a key, or null when it is not a valid Ed25519 key. */
export function keyId(key: Key): string | null {
  const known = keyIds.get(key);
  if (known !== undefined) return known;
  let id: string | null;
  try {
    id = deviceKeyId(fromBase64Url(key));
  } catch {
    id = null;
  }
  if (keyIds.size >= KEY_IDS_KEPT) keyIds.clear();
  keyIds.set(key, id);
  return id;
}

export function sameHolder(a: Key, b: Key): boolean {
  const id = keyId(a);
  return id !== null && id === keyId(b);
}
