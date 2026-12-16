// The campaign's content as the app uses it: names to show, and the engine to derive and predict sheets. Built from
// the packs the table serves; the app ships none.
import {
  createHandlers,
  createRulesCheck,
  srdEngine,
  predict,
  sheetOf,
  type Character,
  type DerivedSheet,
  type Handler,
  type Predictor,
  type RulesCheck,
} from '@twentide/core';
import type { Locale } from './i18n/index.ts';

interface PackEntry {
  readonly kind: string
  readonly text: { readonly en?: { readonly name?: string }, readonly it?: { readonly name?: string } }
}

interface PackFile {
  readonly attribution?: string
  readonly entries: Readonly<Record<string, PackEntry>>
}

export interface Content {
  readonly nameOf: (id: string, locale: Locale) => string
  readonly idsOfKind: (kind: string) => string[]
  readonly derive: (character: Character) => DerivedSheet | null
  /** Shows the player's own commands before the table answers. */
  readonly predict: Predictor
  /** The attribution each pack asks to be shown. */
  readonly attribution: readonly string[]
}

/** `packs` are the parsed pack files; the engine refuses a set it cannot load. */
export function loadContent(packs: readonly unknown[]): Content {
  const loaded = srdEngine.loadPacks(packs);
  const files = packs as readonly PackFile[];
  const entries: Readonly<Record<string, PackEntry>> = Object.assign({}, ...files.map((f) => f.entries));
  let pipeline: { readonly handlers: Readonly<Record<string, Handler>>, readonly rules: RulesCheck } | null = null;
  return {
    nameOf: (id, locale) => {
      const entry = Object.hasOwn(entries, id) ? entries[id] : undefined;
      const name = entry?.text[locale]?.name ?? entry?.text.en?.name;
      return name ?? id.slice(id.indexOf('/') + 1);
    },
    idsOfKind: (kind) => Object.keys(entries).filter((id) => entries[id]?.kind === kind),
    derive: (character) => sheetOf(srdEngine, loaded, character),
    predict: (view, command) => {
      pipeline ??= { handlers: createHandlers(srdEngine, loaded), rules: createRulesCheck(srdEngine, loaded) };
      return predict(view, command, pipeline.handlers, pipeline.rules);
    },
    attribution: files.flatMap((f) => (f.attribution ? [f.attribution] : [])),
  };
}
