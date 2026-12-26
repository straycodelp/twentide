// What the search finds beside the packs: the characters of the campaign and the journal, as far as who searches sees them.
import { byDay, type Character, type CharacterSummary, type NoteText } from '@twentide/core';
import type { Content } from '../content.ts';
import type { Locale } from '../i18n/index.ts';
import { dayText } from './journal.ts';
import { fold, type Own } from './search.ts';
import { classLine } from './class-line.ts';

export const characterResults = (content: Content, characters: readonly (Character | CharacterSummary)[], locale: Locale): readonly Own[] =>
  characters.map((c) => {
    const detail = classLine(content, c.classes, locale);
    return { id: c.id, group: 'character', name: c.name, detail, names: [fold(c.name)], text: fold(detail), body: null };
  });

export const journalResults = (notes: readonly (NoteText & { readonly id: string })[], locale: Locale): readonly Own[] =>
  byDay(notes).map(({ id, title, date, text }) => ({ id, group: 'journal', name: title, detail: dayText(date, locale), names: [fold(title)], text: fold(text), body: text }));
