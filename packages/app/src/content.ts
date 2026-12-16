// The SRD pack in the app: names to show, and the engine to derive own sheets.
import { srdEngine, sheetOf, type Character, type DerivedSheet, type RulesPacks } from '@twentide/core';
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

export const ATTRIBUTION: string = srd.attribution;
