// Domain separation. Every signature and every hash covers a label that names what
// the bytes are: the label in ASCII, a zero byte, then the data. A signature or hash made for one kind of
// object therefore never stands for another, even when one key signs several kinds (a DM device signs commands
// and leases; a table signs facts). The trailing version lets a format change without reusing a label.
import { EncodingError } from '../errors.ts';
import { utf8Encode } from '../encoding/utf8.ts';

const LABEL = /^twentide(\/[a-z0-9-]+)+$/;

/** Labels of what core signs and hashes today. From the first release on, never change one: add a new version instead. */
export const DOMAINS = Object.freeze({
  commandSig: 'twentide/command/sig/1',
  factHash: 'twentide/fact/hash/1',
  factSig: 'twentide/fact/sig/1',
  genesisHash: 'twentide/genesis/hash/1',
  packHash: 'twentide/pack/hash/1',
  stateHash: 'twentide/state/hash/1',
  dice: 'twentide/dice/1',
  authority: 'twentide/authority/derive/1',
  joinCode: 'twentide/join-code/1',
  personRoot: 'twentide/person-root/derive/1',
  recoveryCheck: 'twentide/recovery/check/1',
} as const);

/**
 * The label of a signed trust object, by its `kind`: `campaign` (Genesis), `rotation`, `device`,
 * `grant`, `lease`, `revocation`.
 */
export function signedBodyDomain(kind: string): string {
  if (!/^[a-z]+$/.test(kind)) throw new EncodingError('bad-key', `not a kind: ${kind}`);
  return `twentide/${kind}/sig/1`;
}

/** `label` in ASCII, a zero byte, then `data`: what is actually hashed or signed. */
export function labelled(label: string, data: Uint8Array): Uint8Array {
  if (!LABEL.test(label)) throw new EncodingError('bad-key', `not a label: ${JSON.stringify(label)}`);
  const head = utf8Encode(label);
  const out = new Uint8Array(head.length + 1 + data.length);
  out.set(head, 0);
  out.set(data, head.length + 1);
  return out;
}
