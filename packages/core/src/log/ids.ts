// Ids made by the table.
import { base32nopad } from '@scure/base';

export const ID_BYTES = 16;

export function newEpochId(random: Uint8Array): string {
  if (random.length !== ID_BYTES) throw new RangeError(`an epoch id takes ${ID_BYTES} random bytes`);
  return `ep_${base32nopad.encode(random).toLowerCase()}`;
}
