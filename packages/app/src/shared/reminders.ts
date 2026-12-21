// What an entry's text says of the character's own rolls: advantage, disadvantage, a roll failed at once.
import type { Locale } from '../i18n/index.ts';
import { linesOf } from './rich-text.ts';

export const ROLLS = ['attack', 'check', 'save'] as const;
export type Roll = (typeof ROLLS)[number];

interface Wording {
  /** A sentence about how a roll is made. */
  readonly tells: RegExp
  /** The roll is the character's, not a target's or an attacker's. */
  readonly own: RegExp
  readonly rolls: Readonly<Record<Roll, RegExp>>
}

const WORDING: Readonly<Record<Locale, Wording>> = {
  en: {
    tells: /\b(?:dis)?advantage\b|\bautomatically fail\b/i,
    own: /(?<!\b(?:if|against) )\byou (?:also )?(?:have|give yourself) (?:dis)?advantage\b|\bgives you (?:dis)?advantage\b|\byour attack rolls have\b|\bautomatically fail\b/i,
    rolls: { attack: /\battack rolls?\b/i, check: /\bchecks?\b|\binitiative\b/i, save: /\bsaving throws?\b/i },
  },
  it: {
    tells: /\bs?vantaggio\b|\bfallisc[ei] automaticamente\b/i,
    own: /(?<!\bse |\bnon )\b(?:dispone di|ha|ottiene|subisce) (?:un )?s?vantaggio\b|\bi suoi tiri per colpire (?:dispongono|subiscono)\b|\bfallisce automaticamente\b/i,
    rolls: { attack: /\btir[oi] per colpire\b/i, check: /\bprov[ae]\b|\biniziativa\b/i, save: /\btir[oi] salvezza\b/i },
  },
};

/** An Italian text that speaks to the reader: what "ha" advantage there is somebody else. */
const TO_READER = /\b(?:tu|tuo|tua|tuoi|tue|hai|puoi|sei)\b/i;
const READER_ROLLS = /(?<!\bse |\bnon )\b(?:hai|ottieni|disponi di|subisci) (?:un )?s?vantaggio\b|\bfallisci automaticamente\b/i;

/** The sentences of a text, without the bold title a paragraph may open with. */
const sentencesOf = (text: string): string[] =>
  linesOf(text).flatMap((line) =>
    line
      .replace(/^[-•]\s+/, '')
      .replace(/^\*\*[^*]+\*\*\s*/, '')
      .replaceAll('*', '')
      .split(/(?<=[.!?])\s+(?=\p{Lu})/u),
  );

const about = (sentence: string, roll: Roll, { tells, rolls }: Wording): boolean => tells.test(sentence) && rolls[roll].test(sentence);

/**
 * The sentences to show beside a roll. Whether the text speaks of the character's own roll is read from English when there is
 * one, whose "you" leaves no doubt; what is shown is in `locale` when the entry has it.
 */
export function remindersOf(texts: { readonly en?: string | undefined, readonly it?: string | undefined }, locale: Locale, roll: Roll): string[] {
  const judged: Locale = texts.en === undefined ? 'it' : 'en';
  const text = texts[judged] ?? '';
  const isOwn = judged === 'it' && TO_READER.test(text) ? READER_ROLLS : WORDING[judged].own;
  const own = sentencesOf(text).filter((s) => about(s, roll, WORDING[judged]) && isOwn.test(s));
  const shown = texts[locale];
  if (own.length === 0 || shown === undefined || locale === judged) return own;
  const told = sentencesOf(shown).filter((s) => about(s, roll, WORDING[locale]));
  return told.length > 0 ? told : own;
}
