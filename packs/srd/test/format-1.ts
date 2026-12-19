// The vendor's entries as a format 1 pack, which carries the engine's own format: what the content format is compared with.
import { LANGS, parsePack, type ContentPack, type TwentidePack } from '@twentide/core/packs';
import type { SrdEntry, SrdSource } from '../src/convert.ts';

export const sourceEntries = (source: SrdSource): SrdEntry[] => Object.values(source.files).flatMap((file) => file.entries);

/** The vendor's texts of an entry of `file`, with the keys as the vendor has them. */
export function sourceText(source: SrdSource, file: string, entry: SrdEntry): Record<'en' | 'it', Record<string, string>> {
  const prefix = `${entry.id.slice(entry.id.indexOf('/') + 1)}.`;
  const of = (lang: 'en' | 'it') =>
    Object.fromEntries(Object.entries(source.texts[lang][file] ?? {}).flatMap(([key, text]) => (key.startsWith(prefix) ? [[key.slice(prefix.length), text]] : [])));
  return { en: of('en'), it: of('it') };
}

export function formatOne(source: SrdSource, like: ContentPack): TwentidePack {
  const { format: _format, entries, extends: _none, aliases: _aliases, ...head } = like;
  return parsePack({
    ...head,
    format: 1,
    languages: [...LANGS],
    engine: { name: 'srd-rules-engine', format: '1' },
    entries: Object.fromEntries(
      sourceEntries(source).map((e) => [
        e.id,
        { kind: e.kind, ...(e.parent === undefined ? {} : { parent: e.parent }), text: entries[e.id]?.text ?? {}, data: e.data, ...(e.effects.length > 0 ? { rules: { effects: e.effects } } : {}) },
      ]),
    ),
  });
}
