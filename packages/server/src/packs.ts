// Packs the DM adds from a file. The file comes from outside: nothing of it is kept
// until it has been read whole, validated and loaded together with the campaign's other packs.
import { readFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { srdEngine, type Json, type Storage } from '@twentide/core';
import { PACK_FILE_MAX, type InLanguages, type PackAbout, type PickedPack } from './bridge.ts';
import { addingProblems, idleEntries, PackError, packBytes, packHashOfBytes, parseAnyPack, type AnyPack } from '@twentide/core/packs';

const ADDED_KEY = 'added-packs';

/** A pack as the program loads it. */
export interface PackFile {
  readonly id: string
  readonly visibility: string
  readonly json: unknown
}

/** The packs the program brings, read from their files. */
export function readPackFiles(paths: readonly string[]): PackFile[] {
  return paths.map((path) => {
    const json = JSON.parse(readFileSync(path, 'utf8')) as { id: string, visibility: string };
    return { id: json.id, visibility: json.visibility, json };
  });
}

export type PackProblem = Exclude<PickedPack['problem'], null>;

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
  readonly pack: AnyPack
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

/** What a pack says of itself; one of format 1 says nothing. */
export const aboutOf = (pack: AnyPack): PackAbout =>
  pack.format === 1 ? { authors: [], url: null, description: {} } : { authors: pack.authors ?? [], url: pack.url ?? null, description: pack.description ?? {} };

/** The names of the entries with an effect that counts for nothing yet; `others` name those the pack extends. */
export function idleNames(pack: AnyPack, others: readonly PackFile[]): InLanguages[] {
  if (pack.format === 1) return [];
  const all = [pack, ...others.map((f) => f.json as AnyPack)];
  return idleEntries(pack).map((id) => {
    const text = all.map((p) => p.entries[id]?.text).find((t) => t !== undefined) ?? {};
    const names = Object.entries(text).flatMap(([lang, t]) => (t?.['name'] === undefined ? [] : [[lang, t['name']] as const]));
    return names.length > 0 ? Object.fromEntries(names) : { en: id.slice(id.indexOf('/') + 1) };
  });
}

const SHOWN_MISTAKES = 5;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function parseFile(bytes: Uint8Array): AnyPack {
  try {
    return parseAnyPack(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch (error) {
    if (error instanceof PackError && error.code === 'unsupported') throw new AddPackError('unsupported', error.message);
    throw new AddPackError('notPack', message(error));
  }
}

/** Refuses a pack with a name that leads nowhere, or with what an entry already has. */
function checkNames(pack: AnyPack, others: readonly PackFile[], shown: number): void {
  const mistakes = pack.format === 2 ? addingProblems(pack, others.map((f) => parseAnyPack(f.json))) : [];
  let skipped;
  try {
    skipped = srdEngine.loadPacks([...others.map((f) => f.json), pack]).skipped.filter((s) => s.pack === pack.id);
  } catch (error) {
    throw new AddPackError(mistakes.length > 0 ? 'mistakes' : 'unsupported', mistakes.slice(0, shown).join('; ') || message(error));
  }
  const all = mistakes.length > 0 ? mistakes : skipped.map((s) => `${s.entry}: ${s.problem === 'given' ? 'already has' : 'nothing is called'} ${s.what}`);
  if (all.length > 0) throw new AddPackError('mistakes', all.slice(0, shown).join('; '));
}

const OUR_BUILD = /^twentide\.(\d+)$/;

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
  const build = OUR_BUILD.exec(y);
  if (build) return Number(OUR_BUILD.exec(x)?.[1] ?? 0) >= Number(build[1]);
  return x === '';
}

/** What the packs ask of each other that `files` do not give, as `pack version`. */
function unmet(files: readonly PackFile[]): string[] {
  const packs = files.map((f) => parseAnyPack(f.json));
  return packs.flatMap((pack) =>
    (pack.requires ?? []).flatMap((r) => (packs.some((p) => p.id === r.id && satisfies(p.version, r.version)) ? [] : [`${r.id} ${r.version}`])),
  );
}

/** Refuses to take `id` out of `files` while another pack needs it. */
export function checkRemoval(id: string, files: readonly PackFile[]): void {
  const needing = files.filter((f) => f.id !== id && (parseAnyPack(f.json).requires ?? []).some((r) => r.id === id));
  if (needing.length > 0) throw new AddPackError('required', needing.map((f) => f.id).join(', '));
}

/** Stops loading an added pack. Its bytes stay: a backup or a later addition may want them. */
export async function dropPack(storage: Storage, id: string): Promise<void> {
  const list = (await readList(storage)).filter((a) => a.id !== id);
  await storage.put(ADDED_KEY, list as unknown as Json);
}

/** The hashes of the packs added, those that cannot be read by this program included. */
export const addedHashes = async (storage: Storage): Promise<string[]> => (await readList(storage)).map((a) => a.hash);

const idsOf = (pack: AnyPack): string[] => [...Object.keys(pack.entries), ...Object.keys(pack.aliases ?? {})];

/**
 * Reads and validates the file at `path` against the packs in effect. `builtIn` are the ids of the packs the program
 * brings, which no file may replace; `shown` is how many mistakes to name. Throws AddPackError.
 */
export async function checkPackFile(path: string, loaded: readonly PackFile[], builtIn: ReadonlySet<string>, shown = SHOWN_MISTAKES): Promise<CheckedPack> {
  const pack = parseFile(await readLimited(path));
  if (builtIn.has(pack.id)) throw new AddPackError('builtIn', pack.id);
  const bytes = packBytes(pack);
  const hash = packHashOfBytes(bytes);
  const held = loaded.find((f) => f.id === pack.id);
  const before = held ? parseAnyPack(held.json) : null;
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
  checkNames(pack, others, shown);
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

/** Each pack after those of `files` it requires; packs that require each other keep their order. */
function byRequirement(files: readonly PackFile[]): PackFile[] {
  const needs = new Map(files.map((f) => [f.id, (parseAnyPack(f.json).requires ?? []).map((r) => r.id)]));
  const ordered: PackFile[] = [];
  for (let left = [...files]; left.length > 0; ) {
    const ready = left.filter((f) => !left.some((other) => other !== f && needs.get(f.id)?.includes(other.id)));
    const next = ready.length > 0 ? ready : left;
    ordered.push(...next);
    left = left.filter((f) => !next.includes(f));
  }
  return ordered;
}

/**
 * The added packs that load on top of `builtIn`, and the ids of those that no longer do (bytes gone, or a format this
 * build refuses). Those stay listed, so a later build can load them again.
 */
export async function addedPacks(storage: Storage, builtIn: readonly PackFile[]): Promise<{ readonly files: PackFile[], readonly unreadable: string[] }> {
  const files: PackFile[] = [];
  const unreadable: string[] = [];
  for (const { id, hash } of await readList(storage)) {
    if (builtIn.some((f) => f.id === id)) continue;
    try {
      const bytes = await storage.getPack(hash);
      if (!bytes || packHashOfBytes(bytes) !== hash) throw new Error('the bytes are not those pinned');
      const pack = parseFile(bytes);
      files.push({ id: pack.id, visibility: pack.visibility, json: pack });
    } catch {
      unreadable.push(id);
    }
  }
  const loads = (packs: readonly PackFile[]): boolean => {
    try {
      srdEngine.loadPacks([...builtIn, ...packs].map((f) => f.json));
      return true;
    } catch {
      return false;
    }
  };
  if (files.length === 0 || loads(files)) return { files, unreadable };
  // One of them cannot load: the others do without it. A pack comes after those it requires, so it is the one left out.
  const good = byRequirement(files).reduce<readonly PackFile[]>((kept, f) => (loads([...kept, f]) ? [...kept, f] : kept), []);
  return { files: files.filter((f) => good.includes(f)), unreadable: [...unreadable, ...files.filter((f) => !good.includes(f)).map((f) => f.id)] };
}
