// The secret of the invitation. On the local network it is the QR's: each opening of the table makes a new one, so a QR seen at an earlier session admits nobody; a table
// back within minutes, as after an update, keeps it, so the QR on the screen and the requests waiting stay good.
// On a server the invitation is a link that was sent to people: its secret lasts until it is replaced.
import { fromBase64Url, toBase64Url, type Clock, type Json, type Random, type Storage } from '@twentide/core';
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

/** What is stored to keep `secret`, by key. */
export async function secretEntry(secret: string, { clock, sealer }: Omit<Ports, 'storage'>): Promise<Readonly<Record<string, Json>>> {
  const sealed = toBase64Url(await sealer.seal(fromBase64Url(secret)));
  return { [KEY]: { sealer: sealer.kind, sealed, at: await clock.now() } };
}

export async function keepSecret(secret: string, { storage, ...ports }: Ports): Promise<void> {
  for (const [key, value] of Object.entries(await secretEntry(secret, ports))) await storage.put(key, value);
}

export const forgetSecret = (storage: Storage): Promise<void> => storage.put(KEY, null);

export const newSecret = async (random: Random): Promise<string> => toBase64Url(await random.bytes(SECRET_BYTES));

/** The secret kept, or null when there is none or it was sealed on another PC or by another user. */
async function openKept(kept: Kept | null, sealer: KeySealer): Promise<string | null> {
  if (!kept || kept.sealer !== sealer.kind) return null;
  try {
    return toBase64Url(await sealer.open(fromBase64Url(kept.sealed)));
  } catch {
    return null;
  }
}

/** The secret kept, whenever that was, or a new one, kept at once: a process that is killed loses no link. */
export async function lastingSecret({ random, ...ports }: Ports & { readonly random: Random }): Promise<string> {
  const kept = await openKept((await ports.storage.get(KEY)) as unknown as Kept | null, ports.sealer);
  if (kept !== null) return kept;
  const secret = await newSecret(random);
  await keepSecret(secret, ports);
  return secret;
}

/** The secret kept a moment ago, once, or a new one. */
export async function openingSecret({ storage, clock, sealer, random }: Ports & { readonly random: Random }): Promise<string> {
  const kept = (await storage.get(KEY)) as unknown as Kept | null;
  if (kept) await storage.put(KEY, null);
  const age = kept ? (await clock.now()) - kept.at : Number.POSITIVE_INFINITY;
  const recent = age >= 0 && age <= SECRET_KEPT_MS ? await openKept(kept, sealer) : null;
  return recent ?? newSecret(random);
}
