// The campaign's content as the app uses it: names to show, and the engine to derive and predict sheets. Built from
// the packs the table serves; the app ships none.
import {
  createHandlers,
  createRulesCheck,
  srdEngine,
  monsterInitiative,
  monsterNumbers,
  predict,
  sheetOf,
  toRules,
  type Character,
  type DerivedSheet,
  type Explained,
  type ExplainTarget,
  type Handler,
  type MonsterNumbers,
  type Predictor,
  type RulesCheck,
  type RulesPacks,
  type SpellFacts,
} from '@twentide/core';
import type { Locale } from './i18n/index.ts';
import { activationsOf, castingActivation, type Activation } from './shared/activation.ts';
import { remindersOf, type Roll } from './shared/reminders.ts';
import { readDuration, type SpellDuration } from './shared/spell-duration.ts';

export interface EntryText {
  /** The texts of a kind of its own (a species' traits, what a feat asks) are read by their key. */
  readonly [key: string]: string | undefined
  readonly name?: string
  readonly desc?: string
  readonly duration?: string
  readonly castingTime?: string
}

export interface PackEntry {
  readonly kind: string
  /** The class of a subclass, the species of a lineage. */
  readonly parent?: string
  readonly visibility?: 'dm'
  /** What the entry gives; only those that name another entry are read here. */
  readonly effects?: readonly {
    readonly type: string
    readonly id?: string
    /** Of a choice: what is picked from, and as what. */
    readonly from?: readonly string[]
    readonly grants?: string
    /** Of a proficiency. */
    readonly category?: string
    readonly target?: string
  }[]
  readonly data?: { readonly class?: string, readonly level?: number, readonly builtIn?: boolean } & Readonly<Record<string, unknown>>
  /** By language: the app's, and any other a pack is written in. */
  readonly text: Readonly<Record<string, EntryText | undefined>>
}

/** What `texts` say in `locale`, else in English, else in the first language that has it. */
export function inLanguage<T, V>(texts: Readonly<Record<string, T | undefined>>, locale: Locale, read: (text: T) => V | undefined): V | undefined {
  for (const lang of [locale, 'en', 'it', ...Object.keys(texts).toSorted()]) {
    const text = texts[lang];
    const found = text === undefined ? undefined : read(text);
    if (found !== undefined) return found;
  }
  return undefined;
}

interface PackFile {
  readonly attribution?: string
  readonly entries: Readonly<Record<string, PackEntry>>
}

export interface Content {
  readonly nameOf: (id: string, locale: Locale) => string
  /** The entry an id stands for, as its pack has it; null when no pack has it. */
  readonly entry: (id: string) => PackEntry | null
  /** The entry's description in `locale`, else in another language; empty when it has none. */
  readonly descOf: (id: string, locale: Locale) => string
  /** The entries offered in pickers; a player is never offered a DM-only one, nor any monster. */
  readonly idsOfKind: (kind: string) => string[]
  readonly parentOf: (id: string) => string | null
  /** The class and level that give a class feature; null for anything else. */
  readonly featureOrigin: (id: string) => { readonly class: string, readonly level: number } | null
  /** Whether an entry is the rules' own plumbing, never offered by itself. */
  readonly builtIn: (id: string) => boolean
  /** Whether an item asks for attunement. */
  readonly attunement: (id: string) => boolean
  /** Whether an item is only carried, as gear, tools and vehicles are, rather than worn or wielded. */
  readonly carried: (id: string) => boolean
  /** How long a spell lasts by its text; null for one that does not, or whose text cannot be read. */
  readonly duration: (id: string) => SpellDuration | null
  /** What using an entry, or casting a spell, takes of a turn; empty when it takes nothing or longer. */
  readonly activations: (id: string) => readonly Activation[]
  /** What an entry's text says of a roll its holder makes. */
  readonly reminders: (id: string, locale: Locale, roll: Roll) => readonly string[]
  /** What casting a spell needs to know; null for anything else. */
  readonly spell: (id: string) => SpellFacts | null
  /** The armor class and average hit points a monster entry proposes; null for each the entry does not give. */
  readonly monsterNumbers: (id: string) => MonsterNumbers
  /** What a monster entry adds to its initiative roll; null when the entry does not say. */
  readonly monsterInitiative: (id: string) => number | null
  /** The experience points a monster entry gives; null when the entry gives none. */
  readonly monsterXp: (id: string) => number | null
  readonly derive: (character: Character) => DerivedSheet | null
  /** The loaded packs, for the rules a screen shares with the table. */
  readonly rules: RulesPacks
  /** A number of the sheet taken apart into its parts; null when it has none. */
  readonly explain: (character: Character, target: ExplainTarget) => Explained | null
  /** Shows the player's own commands before the table answers. */
  readonly predict: Predictor
  /** The attribution each pack asks to be shown. */
  readonly attribution: readonly string[]
}

/**
 * `packs` are the parsed pack files; the engine refuses a set it cannot load. On a player's device a player-visible pack
 * arrives whole, DM-only entries included: `player` keeps them out of the pickers.
 */
export function loadContent(packs: readonly unknown[], options: { readonly player?: boolean } = {}): Content {
  const loaded = srdEngine.loadPacks(packs);
  const files = packs as readonly PackFile[];
  const entries: Readonly<Record<string, PackEntry>> = Object.assign({}, ...files.map((f) => f.entries));
  /** The entry an id stands for: saved data may hold one retired since. */
  const entryOf = (id: string): PackEntry | undefined => {
    const live = loaded.resolve(id);
    return live === null ? undefined : entries[live];
  };
  let pipeline: { readonly handlers: Readonly<Record<string, Handler>>, readonly rules: RulesCheck } | null = null;
  return {
    nameOf: (id, locale) => {
      const entry = entryOf(id);
      const name = entry && inLanguage(entry.text, locale, (text) => text.name);
      return name ?? id.slice(id.indexOf('/') + 1);
    },
    entry: (id) => entryOf(id) ?? null,
    descOf: (id, locale) => {
      const entry = entryOf(id);
      return (entry && inLanguage(entry.text, locale, (text) => text.desc)) ?? '';
    },
    idsOfKind: (kind) =>
      options.player === true && kind === 'monster'
        ? []
        : Object.keys(entries).filter((id) => entries[id]?.kind === kind && !(options.player === true && entries[id]?.visibility === 'dm')),
    parentOf: (id) => entryOf(id)?.parent ?? null,
    featureOrigin: (id) => {
      const entry = entryOf(id);
      const { class: cls, level } = entry?.data ?? {};
      return entry?.kind === 'feature' && cls !== undefined && level !== undefined ? { class: cls, level } : null;
    },
    builtIn: (id) => entryOf(id)?.data?.builtIn === true,
    attunement: (id) => loaded.attunement(id),
    carried: (id) => {
      const data = entryOf(id)?.data;
      return ['gear', 'tool', 'vehicle'].some((kind) => data?.[kind] !== undefined);
    },
    duration: (id) => {
      const entry = entryOf(id);
      if (entry?.kind !== 'spell') return null;
      const { en, it } = entry.text;
      return readDuration(en?.duration, en?.desc) ?? readDuration(it?.duration, it?.desc);
    },
    activations: (id) => {
      const entry = entryOf(id);
      if (entry === undefined) return [];
      const text = entry.text['en'] ?? entry.text['it'];
      if (entry.kind !== 'spell') return activationsOf(entry.data?.['activation'], text?.desc ?? '');
      const casting = castingActivation(text?.castingTime ?? '');
      return casting === null ? [] : [casting];
    },
    reminders: (id, locale, roll) => remindersOf({ en: entryOf(id)?.text['en']?.desc, it: entryOf(id)?.text['it']?.desc }, locale, roll),
    spell: (id) => loaded.spell(id),
    monsterNumbers: (id) => monsterNumbers(entryOf(id)?.data),
    monsterInitiative: (id) => monsterInitiative(entryOf(id)?.data),
    monsterXp: (id) => {
      const xp = entryOf(id)?.data?.['xp'];
      return typeof xp === 'number' && Number.isSafeInteger(xp) && xp >= 0 ? xp : null;
    },
    derive: (character) => sheetOf(srdEngine, loaded, character),
    rules: loaded,
    explain: (character, target) => {
      try {
        return srdEngine.explain(toRules(character), loaded, target);
      } catch {
        return null;
      }
    },
    predict: (view, command) => {
      pipeline ??= { handlers: createHandlers(srdEngine, loaded), rules: createRulesCheck(srdEngine, loaded) };
      return predict(view, command, pipeline.handlers, pipeline.rules);
    },
    attribution: files.flatMap((f) => (f.attribution ? [f.attribution] : [])),
  };
}
