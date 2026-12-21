// The secret of the invitation. On the local network it is the QR's: each opening of the table makes a new one, so a QR seen at an earlier session admits nobody; a table
// back within minutes, as after an update, keeps it, so the QR on the screen and the requests waiting stay good.
import { fromBase64Url, toBase64Url, type Clock, type Random, type Storage } from '@twentide/core';
import type { KeySealer } from './sealer.ts';

const KEY = 'joinSecret';
const SECRET_BYTES = 16;
export const SECRET_KEPT_MS = 10 * 60_000;

interface Kept {
  readonly sealer: string
  readonly sealed: string
  readonly at: number
}

interface Ports {
  readonly storage: Storage
  readonly clock: Clock
  readonly sealer: KeySealer
}

export async function keepSecret(secret: string, { storage, clock, sealer }: Ports): Promise<void> {
  const sealed = toBase64Url(await sealer.seal(fromBase64Url(secret)));
  await storage.put(KEY, { sealer: sealer.kind, sealed, at: await clock.now() });
}

export const forgetSecret = (storage: Storage): Promise<void> => storage.put(KEY, null);

/** The secret kept a moment ago, once, or a new one. */
export async function openingSecret({ storage, clock, sealer, random }: Ports & { readonly random: Random }): Promise<string> {
  const kept = (await storage.get(KEY)) as unknown as Kept | null;
  if (kept) await storage.put(KEY, null);
  const age = kept ? (await clock.now()) - kept.at : Number.POSITIVE_INFINITY;
  if (kept && kept.sealer === sealer.kind && age >= 0 && age <= SECRET_KEPT_MS) {
    try {
      return toBase64Url(await sealer.open(fromBase64Url(kept.sealed)));
    } catch {
      // Sealed on another PC or by another user: a new one is made.
    }
  }
  return toBase64Url(await random.bytes(SECRET_BYTES));
}
