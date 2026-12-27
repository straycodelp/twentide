// The engine's SRD 5.2 data and texts to our pack format. A pure function: reading the files is
// load.ts. Nothing may be lost or invented: every entry is kept as it is, but for
// the proficiencies of a weapon that have no entry (weapon-names.ts), and every text key of both languages
// must belong to exactly one entry, or the conversion stops.
import { LANGS, parseContentPack, type ContentPack, type Lang } from '@twentide/core/packs';
import { fromEngine, type Draft } from './from-engine.ts';
import { withMagicItems } from './magic-items.ts';
import { ACTION_ENTRIES } from './actions.ts';
import { withOurs } from './ours.ts';
import { withKnownProficiencies } from './weapon-names.ts';

export interface SrdEntry {
  readonly id: string;
  readonly kind: string;
  readonly parent?: string;
  readonly effects: readonly unknown[];
  readonly data: Readonly<Record<string, unknown>>;
}

export interface SrdFile {
  readonly manifest: {
    readonly id: string;
    readonly ruleset: string;
    readonly version: string;
    readonly license: string;
    readonly attribution: string;
  };
  readonly entries: readonly SrdEntry[];
}

export interface SrdSource {
  /** By file name without extension (`spells`, `classes`...). */
  readonly files: Record<string, SrdFile>;
  /** Language, then file name, then the flat text keys of that file (`acid-arrow.name`). */
  readonly texts: Record<Lang, Record<string, Record<string, string>>>;
}

export interface SrdOptions {
  readonly version: string;
  readonly title: Record<Lang, string>;
  /** The statement the SRD asks for, word for word. */
  readonly attribution: string;
  /** Added after it: what was changed, and where the structured data and the translations come from. */
  readonly notice: string;
}

const byName = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : 1);

function manifestKey(file: SrdFile): string {
  const m = file.manifest;
  return JSON.stringify([m.id, m.ruleset, m.version, m.license, m.attribution]);
}

/** The text keys of `file` for one language, grouped by the entry that owns them. */
function textsByEntry(lang: Lang, name: string, file: SrdFile, keys: Record<string, string>): Map<string, Record<string, string>> {
  const owners = new Map(file.entries.map((entry) => [entry.id.slice(entry.id.indexOf('/') + 1), entry.id]));
  const grouped = new Map<string, Record<string, string>>();
  for (const [key, text] of Object.entries(keys)) {
    const dot = key.indexOf('.');
    const owner = dot > 0 ? owners.get(key.slice(0, dot)) : undefined;
    if (owner === undefined) throw new Error(`text key ${lang}/${name}/${key} belongs to no entry`);
    const own = grouped.get(owner) ?? {};
    own[key.slice(dot + 1)] = text;
    grouped.set(owner, own);
  }
  return grouped;
}

export function convertSrd(source: SrdSource, options: SrdOptions): ContentPack {
  const files = Object.entries(source.files).toSorted(byName);
  const first = files[0]?.[1];
  if (!first) throw new Error('no source files');
  for (const [name, file] of files) {
    if (manifestKey(file) !== manifestKey(first)) throw new Error(`the manifest of ${name} differs from the others`);
  }

  const entries: Record<string, Draft> = {};
  for (const [name, file] of files) {
    const grouped = Object.fromEntries(
      LANGS.map((lang) => {
        const keys = source.texts[lang][name];
        if (!keys) throw new Error(`no ${lang} texts for ${name}`);
        return [lang, textsByEntry(lang, name, file, keys)] as const;
      }),
    ) as Record<Lang, Map<string, Record<string, string>>>;

    for (const entry of file.entries) {
      if (entry.id in entries) throw new Error(`${entry.id} appears twice`);
      const text = Object.fromEntries(
        LANGS.flatMap((lang) => {
          const own = grouped[lang].get(entry.id);
          return own ? [[lang, own] as const] : [];
        }),
      );
      entries[entry.id] = withOurs(entry.id, fromEngine(entry, text));
    }
  }

  for (const [id, draft] of Object.entries(ACTION_ENTRIES)) {
    if (id in entries) throw new Error(`${id} appears twice`);
    // A rule is text only: the format gives it no data.
    entries[id] = draft as Draft;
  }

  return parseContentPack({
    kind: 'pack',
    format: 2,
    id: first.manifest.id,
    version: options.version,
    title: options.title,
    licence: first.manifest.license,
    attribution: `${options.attribution}\n\n${options.notice}`,
    visibility: 'players',
    languages: [...LANGS],
    // Monsters are the DM's; everything else in the SRD is for the players too.
    entries: Object.fromEntries(Object.entries(withMagicItems(withKnownProficiencies(entries))).map(([id, e]) => [id, e.kind === 'monster' ? { ...e, visibility: 'dm' } : e])),
  });
}
