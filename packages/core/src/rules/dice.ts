// Dice from a seed: the same seed gives the same rolls, so handlers stay pure.
import { sha256 } from '../crypto/hash.ts';
import { DOMAINS, labelled } from '../crypto/domains.ts';

export const DICE_SEED_LENGTH = 32;

export interface Dice {
  /** A face from 1 to `sides`, every one equally likely. */
  roll(sides: number): number
}

/** A stream of bytes that depends only on the seed: SHA-256 of the seed and a block counter. */
export function seededBytes(seed: Uint8Array): (length: number) => Uint8Array {
  if (seed.length !== DICE_SEED_LENGTH) throw new RangeError(`a seed is ${DICE_SEED_LENGTH} bytes`);
  const input = new Uint8Array(DICE_SEED_LENGTH + 4);
  input.set(seed);
  const view = new DataView(input.buffer);
  let counter = 0;
  let block: Uint8Array = new Uint8Array(0);
  let used = 0;
  return (length) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (used === block.length) {
        view.setUint32(DICE_SEED_LENGTH, counter++);
        block = sha256(labelled(DOMAINS.dice, input));
        used = 0;
      }
      out[i] = block[used++] as number;
    }
    return out;
  };
}

export function createDice(seed: Uint8Array): Dice {
  const next = seededBytes(seed);
  return {
    roll(sides) {
      if (!Number.isSafeInteger(sides) || sides < 1 || sides > 2 ** 32) throw new RangeError(`no die has ${sides} faces`);
      // Values at or above the last multiple of `sides` are drawn again, so that no face is likelier.
      const limit = Math.floor(2 ** 32 / sides) * sides;
      let value: number;
      do {
        value = new DataView(next(4).buffer).getUint32(0);
      } while (value >= limit);
      return (value % sides) + 1;
    },
  };
}
