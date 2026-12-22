// The days of the journal, and an entry being written.
import type { NoteText } from '@twentide/core';

const two = (n: number): string => String(n).padStart(2, '0');

/** The day at the table's own clock, as the journal keeps it. */
export function dayOf(at: Date): string {
  return `${String(at.getFullYear()).padStart(4, '0')}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** A kept day in words. It is a day, not a moment: no time zone moves it. */
export const dayText = (day: string, locale: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { dateStyle: 'long', timeZone: 'UTC' });

/** What the DM is writing, kept by the app while another section is open. */
export interface Draft extends NoteText {
  readonly id: string
  /** The entry as it was when the writing began; null for a new one. */
  readonly from: NoteText | null
}

/** Whether leaving `draft` would lose something. */
export function isTouched({ from, title, date, text }: Draft): boolean {
  if (from === null) return title.trim() !== '' || text.trim() !== '';
  return title !== from.title || date !== from.date || text !== from.text;
}

const LONG_TEXT = 500;
const LONG_LINES = 6;

/** Whether a text would fill the page of the journal by itself. */
export const isLong = (text: string): boolean => text.length > LONG_TEXT || text.split('\n').length > LONG_LINES;
