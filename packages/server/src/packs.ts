// Packs the DM adds from a file. The file comes from outside: nothing of it is kept
// until it has been read whole, validated and loaded together with the campaign's other packs.
import { open } from 'node:fs/promises';
import { srdEngine, type Json, type Storage } from '@twentide/core';
import { packBytes, packHashOfBytes, parsePack, type TwentidePack } from '@twentide/core/packs';

export const PACK_FILE_MAX = 32 * 1024 * 1024;
const ADDED_KEY = 'added-packs';

/** A pack as the program loads it. */
export interface PackFile {
  readonly id: string
  readonly visibility: string
  readonly json: unknown
}

export type PackProblem = 'file' | 'tooBig' | 'notPack' | 'builtIn' | 'same' | 'requires' | 'required' | 'dropsIds' | 'unsupported';

export class AddPackError extends Error {
  override readonly name = 'AddPackError';
  readonly problem: PackProblem;
  readonly detail: string;

  constructor(problem: PackProblem, detail = '') {
    super(detail ? `${problem}: ${detail}` : problem);
    this.problem = problem;
    this.detail = detail;
  }
}

/** A validated pack, ready to be kept. */
export interface CheckedPack {
  readonly file: PackFile
  readonly pack: TwentidePack
  readonly bytes: Uint8Array
  readonly hash: string
  /** The version of the pack with this id that it replaces, or null. */
  readonly replaces: string | null
}

interface Added {
  readonly id: string
  readonly hash: string
}

/** At most `PACK_FILE_MAX` bytes of a regular file, so a device or a growing file cannot fill the memory. */
async function readLimited(path: string): Promise<Uint8Array> {
  let handle;
  try {
    handle = await open(path, 'r');
    const stat = await handle.stat();
    if (!stat.isFile()) throw new AddPackError('file');
    if (stat.size > PACK_FILE_MAX) throw new AddPackError('tooBig');
    const buffer = new Uint8Array(stat.size);
    let at = 0;
    while (at < buffer.length) {
      const { bytesRead } = await handle.read(buffer, at, buffer.length - at, at);
      if (bytesRead === 0) break;
      at += bytesRead;
    }
    return buffer.subarray(0, at);
  } catch (error) {
    if (error instanceof AddPackError) throw error;
    throw new AddPackError('file', error instanceof Error ? error.message : String(error));
  } finally {
    await handle?.close();
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function parseFile(bytes: Uint8Array): TwentidePack {
  try {
    return parsePack(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch (error) {
    throw new AddPackError('notPack', message(error));
  }
}

const TWENTIDE_BUILD = /^twentide\.(\d+)$/;

/** `x.y.z-suffix` as its numbers and its suffix, empty when it has none. */
function parts(version: string): [number[], string] {
  const cut = version.indexOf('-');
  return [(cut < 0 ? version : version.slice(0, cut)).split('.').map(Number), cut < 0 ? '' : version.slice(cut + 1)];
}

/**
 * Whether version `have` is `want` or later. `x.y.z-twentide.N` is build N of our pack of `x.y.z`,
 * after the plain `x.y.z`, unlike a semver pre-release.
 */
export function satisfies(have: string, want: string): boolean {
  const [a, x] = parts(have);
  const [b, y] = parts(want);
  const at = a.findIndex((n, i) => n !== b[i]);
  if (at >= 0) return (a[at] ?? 0) > (b[at] ?? 0);
  if (y === '' || x === y) return true;
  const build = TWENTIDE_BUILD.exec(y);
  if (build) return Number(TWENTIDE_BUILD.exec(x)?.[1] ?? 0) >= Number(build[1]);
  return x === '';
}

/** What the packs ask of each other that `files` do not give, as `pack version`. */
function unmet(files: readonly PackFile[]): string[] {
  const packs = files.map((f) => parsePack(f.json));
  return packs.flatMap((pack) =>
    (pack.requires ?? []).flatMap((r) => (packs.some((p) => p.id === r.id && satisfies(p.version, r.version)) ? [] : [`${r.id} ${r.version}`])),
  );
}

/** Refuses to take `id` out of `files` while another pack needs it. */
export function checkRemoval(id: string, files: readonly PackFile[]): void {
  const needing = files.filter((f) => f.id !== id && (parsePack(f.json).requires ?? []).some((r) => r.id === id));
  if (needing.length > 0) throw new AddPackError('required', needing.map((f) => f.id).join(', '));
}

/** Stops loading an added pack. Its bytes stay: a backup or a later addition may want them. */
export async function dropPack(storage: Storage, id: string): Promise<void> {
  const list = (await readList(storage)).filter((a) => a.id !== id);
  await storage.put(ADDED_KEY, list as unknown as Json);
}

const idsOf = (pack: TwentidePack): string[] => [...Object.keys(pack.entries), ...Object.keys(pack.aliases ?? {})];

/**
 * Reads and validates the file at `path` against the packs in effect. `builtIn` are the ids of the packs the program
 * brings, which no file may replace. Throws AddPackError.
 */
export async function checkPackFile(path: string, loaded: readonly PackFile[], builtIn: ReadonlySet<string>): Promise<CheckedPack> {
  const pack = parseFile(await readLimited(path));
  if (builtIn.has(pack.id)) throw new AddPackError('builtIn', pack.id);
  const bytes = packBytes(pack);
  const hash = packHashOfBytes(bytes);
  const held = loaded.find((f) => f.id === pack.id);
  const before = held ? parsePack(held.json) : null;
  if (before) {
    if (packHashOfBytes(packBytes(before)) === hash) throw new AddPackError('same', pack.id);
    // An id never stops working: the new file keeps each one, as an entry or an alias.
    const kept = new Set(idsOf(pack));
    const lost = idsOf(before).filter((id) => !kept.has(id));
    if (lost.length > 0) throw new AddPackError('dropsIds', `${lost.length}: ${lost.slice(0, 3).join(', ')}`);
  }
  const others = loaded.filter((f) => f.id !== pack.id);
  const file: PackFile = { id: pack.id, visibility: pack.visibility, json: pack };
  const missing = unmet([...others, file]);
  if (missing.length > 0) throw new AddPackError('requires', missing.join(', '));
  try {
    srdEngine.loadPacks([...others, file].map((f) => f.json));
  } catch (error) {
    throw new AddPackError('unsupported', message(error));
  }
  return { file, pack, bytes, hash, replaces: before?.version ?? null };
}

async function readList(storage: Storage): Promise<Added[]> {
  return ((await storage.get(ADDED_KEY)) as unknown as Added[] | null) ?? [];
}

/** Keeps a checked pack with the campaign; the table loads it from its next opening. */
export async function keepPack(storage: Storage, checked: CheckedPack): Promise<void> {
  const { file, bytes, hash } = checked;
  await storage.putPack(hash, bytes);
  const others = (await readList(storage)).filter((a) => a.id !== file.id);
  const list = [...others, { id: file.id, hash }].toSorted((a, b) => a.id.localeCompare(b.id));
  await storage.put(ADDED_KEY, list as unknown as Json);
}

/**
 * The added packs that load on top of `builtIn`, and the ids of those that no longer do (bytes gone, or a format this
 * build refuses). Those stay listed, so a later build can load them again.
 */
export async function addedPacks(storage: Storage, builtIn: readonly PackFile[]): Promise<{ readonly files: PackFile[], readonly unreadable: string[] }> {
  const files: PackFile[] = [];
  const unreadable: string[] = [];
  let waiting: PackFile[] = [];
  for (const { id, hash } of await readList(storage)) {
    if (builtIn.some((f) => f.id === id)) continue;
    try {
      const bytes = await storage.getPack(hash);
      if (!bytes || packHashOfBytes(bytes) !== hash) throw new Error('the bytes are not those pinned');
      const pack = parseFile(bytes);
      waiting.push({ id: pack.id, visibility: pack.visibility, json: pack });
    } catch {
      unreadable.push(id);
    }
  }
  // A pack may extend one listed after it: each pass loads what it can on top of the others, until none is left.
  for (let loaded = true; loaded && waiting.length > 0; ) {
    const left: PackFile[] = [];
    for (const file of waiting) {
      try {
        srdEngine.loadPacks([...builtIn, ...files, file].map((f) => f.json));
        files.push(file);
      } catch {
        left.push(file);
      }
    }
    loaded = left.length < waiting.length;
    waiting = left;
  }
  return { files, unreadable: [...unreadable, ...waiting.map((f) => f.id)] };
}
