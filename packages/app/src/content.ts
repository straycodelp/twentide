// The SRD pack in the app: names to show, and the engine to derive own sheets.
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
  type RulesPacks,
} from '@twentide/core';
import srd from '../../../packs/srd/srd52-5.2.1.twentide.json';
import type { Locale } from './i18n/index.ts';

interface PackEntry {
  readonly kind: string
  readonly text: { readonly en?: { readonly name?: string }, readonly it?: { readonly name?: string } }
}

const entries = srd.entries as unknown as Readonly<Record<string, PackEntry>>;
let packs: RulesPacks | null = null;

const loaded = (): RulesPacks => (packs ??= srdEngine.loadPacks([srd]));

export function nameOf(id: string, locale: Locale): string {
  const entry = entries[id];
  const name = entry?.text[locale]?.name ?? entry?.text.en?.name;
  return name ?? id.slice(id.indexOf('/') + 1);
}

export function idsOfKind(kind: string): string[] {
  return Object.keys(entries).filter((id) => entries[id]?.kind === kind);
}

export function derive(character: Character): DerivedSheet | null {
  return sheetOf(srdEngine, loaded(), character);
}

let pipeline: { readonly handlers: Readonly<Record<string, Handler>>, readonly rules: RulesCheck } | null = null;

/** Shows the player's own commands before the table answers. */
export const predictor: Predictor = (view, command) => {
  pipeline ??= { handlers: createHandlers(loaded()), rules: createRulesCheck(srdEngine, loaded()) };
  return predict(view, command, pipeline.handlers, pipeline.rules);
};

export const ATTRIBUTION: string = srd.attribution;
