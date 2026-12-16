// Clock and randomness of a Node process.
import { randomBytes } from 'node:crypto';
import type { Clock, Random } from '@twentide/core';

export const systemClock: Clock = {
  now: async () => Date.now(),
  // Unreferenced: a pending wait never keeps the process alive.
  wait: (ms) => new Promise((done) => setTimeout(done, ms).unref()),
};

export const systemRandom: Random = {
  bytes: async (length) => new Uint8Array(randomBytes(length)),
};
