import { DOMAINS, labelled } from '../crypto/domains.ts';
import { sha256 } from '../crypto/hash.ts';
import { toBase64Url } from '../encoding/base64url.ts';
import { canonicalBytes } from '../encoding/json.ts';
import type { TwentidePack } from './schema.ts';

/** The bytes of a pack file: canonical JSON, so the same pack is the same file everywhere. */
export function packBytes(pack: TwentidePack): Uint8Array {
  return canonicalBytes(pack);
}

/** What a campaign pins: SHA-256 of the labelled canonical bytes, base64url. */
export function packHash(pack: TwentidePack): string {
  return packHashOfBytes(packBytes(pack));
}

/** The hash of a pack file's bytes, to check a pack received from the table. */
export function packHashOfBytes(bytes: Uint8Array): string {
  return toBase64Url(sha256(labelled(DOMAINS.packHash, bytes)));
}
