// Reads the pinned rules engine from disk. The only file access of the SRD package besides the build outputs.
import { readdirSync, readFileSync } from 'node:fs';
import { LANGS, type Lang } from '@twentide/core/packs';
import type { SrdFile, SrdSource } from './convert.ts';

export const VENDOR = new URL('../../../vendor/srd-rules-engine/', import.meta.url);
export const PACK_FILE = new URL('../srd52-5.2.1-twentide.17.twentide.json', import.meta.url);
export const SNAPSHOT_FILE = new URL('../ids.snapshot.txt', import.meta.url);

const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));

export function loadSource(vendor: URL = VENDOR): SrdSource {
  const names = readdirSync(new URL('data/srd52/', vendor))
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .toSorted();
  // The vendored files are the engine's own, already validated by its schema in its tests; convertSrd and the
  // pack schema check what matters to us.
  const files = Object.fromEntries(names.map((name) => [name, readJson(new URL(`data/srd52/${name}.json`, vendor)) as SrdFile]));
  const texts = Object.fromEntries(
    LANGS.map((lang) => [
      lang,
      Object.fromEntries(names.map((name) => [name, readJson(new URL(`locales/${lang}/srd52/${name}.json`, vendor)) as Record<string, string>])),
    ]),
  ) as Record<Lang, Record<string, Record<string, string>>>;
  return { files, texts };
}
