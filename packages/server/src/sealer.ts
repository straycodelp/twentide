// How the program's keys are kept at rest: sealed by the operating system on the PC, so a copy
// of the database alone does not hold them.
import { canonicalBytes, fromBase64Url, toBase64Url, utf8Decode } from '@twentide/core';

export interface KeySealer {
  /** What seals the keys, recorded beside them: a database sealed by one kind is not opened by another. */
  readonly kind: string
  seal(plain: Uint8Array): Promise<Uint8Array>
  open(sealed: Uint8Array): Promise<Uint8Array>
}

/** Keys kept as they are: for tests, and for a server until it has its own protection. */
export const unsealed: KeySealer = {
  kind: 'none',
  seal: async (plain) => plain,
  open: async (sealed) => sealed,
};

/** The seeds of a campaign's keys, base64url. */
export interface Seeds {
  readonly authority: string
  readonly table: string
  readonly dm: string
}

export interface SealedSeeds {
  readonly sealer: string
  readonly sealed: string
}

export async function sealSeeds(seeds: Seeds, sealer: KeySealer): Promise<SealedSeeds> {
  return { sealer: sealer.kind, sealed: toBase64Url(await sealer.seal(canonicalBytes(seeds))) };
}

export async function openSeeds(kept: SealedSeeds, sealer: KeySealer): Promise<Seeds> {
  if (kept.sealer !== sealer.kind) throw new Error(`the keys were sealed by "${kept.sealer}", and this program seals them by "${sealer.kind}"`);
  const seeds = JSON.parse(utf8Decode(await sealer.open(fromBase64Url(kept.sealed)))) as Partial<Seeds>;
  if (typeof seeds.authority !== 'string' || typeof seeds.table !== 'string' || typeof seeds.dm !== 'string') throw new Error('the sealed keys are not readable');
  return seeds as Seeds;
}
