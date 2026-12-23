// The service key, which seals the keys of every campaign. It is kept outside the data and its backups. A campaign's
// process is given only the keys derived for that campaign, so it cannot open another's.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { KeySealer } from '../sealer.ts';

export const KEY_BYTES = 32;
const ID_BYTES = 8;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 1;
const HEAD_BYTES = 1 + ID_BYTES;
const CIPHER = 'aes-256-gcm';

/** A key of the service, or one derived from it: `id` says which of the service's, and is written beside what it sealed. */
export interface ServiceKey {
  /** The first bytes of the key's hash, in hexadecimal. */
  readonly id: string
  readonly secret: Uint8Array
}

/**
 * The service's keys from the text of their file: one a line, 32 bytes in base64url. The first seals; the others still
 * open what they sealed, so a key is changed by writing a new line above it.
 */
export function parseServiceKeys(text: string): ServiceKey[] {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (lines.length === 0) throw new Error('there is no service key');
  return lines.map((line, i) => {
    const secret = new Uint8Array(Buffer.from(line, 'base64url'));
    if (!/^[\w-]+$/.test(line) || secret.length !== KEY_BYTES) throw new Error(`line ${i + 1} of the service keys is not ${KEY_BYTES} bytes in base64url`);
    return { id: createHash('sha256').update(secret).digest('hex').slice(0, ID_BYTES * 2), secret };
  });
}

/** The keys for the campaign at `slug` alone. */
export const campaignKeys = (keys: readonly ServiceKey[], slug: string): ServiceKey[] =>
  keys.map(({ id, secret }) => ({ id, secret: new Uint8Array(hkdfSync('sha256', secret, '', `twentide/campaign/${slug}`, KEY_BYTES)) }));

/** What signs the cookies of the sessions: with a new first key, everybody signs in again. */
export function accountsSecret([current]: readonly ServiceKey[]): string {
  if (!current) throw new Error('there is no service key');
  return Buffer.from(hkdfSync('sha256', current.secret, '', 'twentide/accounts', KEY_BYTES)).toString('base64url');
}

/** Seals with the first key, and opens with the one that sealed. */
export function serviceSealer(keys: readonly ServiceKey[]): KeySealer {
  const [current] = keys;
  if (!current) throw new Error('there is no service key');
  return {
    kind: 'service',
    seal: async (plain) => {
      const head = Buffer.concat([Uint8Array.of(VERSION), Buffer.from(current.id, 'hex')]);
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv(CIPHER, current.secret, nonce).setAAD(head);
      const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
      return new Uint8Array(Buffer.concat([head, nonce, cipher.getAuthTag(), sealed]));
    },
    open: async (sealed) => {
      const bytes = Buffer.from(sealed);
      if (bytes[0] !== VERSION || bytes.length < HEAD_BYTES + NONCE_BYTES + TAG_BYTES) throw new Error('not sealed by this service');
      const id = bytes.subarray(1, HEAD_BYTES).toString('hex');
      const key = keys.find((k) => k.id === id);
      if (!key) throw new Error(`the service key ${id} is missing`);
      const tagAt = HEAD_BYTES + NONCE_BYTES;
      const decipher = createDecipheriv(CIPHER, key.secret, bytes.subarray(HEAD_BYTES, tagAt), { authTagLength: TAG_BYTES })
        .setAAD(bytes.subarray(0, HEAD_BYTES))
        .setAuthTag(bytes.subarray(tagAt, tagAt + TAG_BYTES));
      return new Uint8Array(Buffer.concat([decipher.update(bytes.subarray(tagAt + TAG_BYTES)), decipher.final()]));
    },
  };
}
