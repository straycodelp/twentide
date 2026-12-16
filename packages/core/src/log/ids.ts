// Ids made by the table.
import { base32nopad } from '@scure/base';

export const ID_BYTES = 16;

export function newEpochId(random: Uint8Array): string {
  if (random.length !== ID_BYTES) throw new RangeError(`an epoch id takes ${ID_BYTES} random bytes`);
  return `ep_${base32nopad.encode(random).toLowerCase()}`;
}

/** `prefix` and 16 random bytes in lowercase base32, the form of every id made from randomness. */
export function newId(prefix: string, random: Uint8Array): string {
  if (!/^[a-z]+$/.test(prefix)) throw new RangeError(`not an id prefix: ${prefix}`);
  if (random.length !== ID_BYTES) throw new RangeError(`an id takes ${ID_BYTES} random bytes`);
  return `${prefix}_${base32nopad.encode(random).toLowerCase()}`;
}

export const newCampaignId = (random: Uint8Array): string => newId('cmp', random);
