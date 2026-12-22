import { describe, expect, it } from 'vitest';
import { dayOf, dayText, isLong, isTouched, type Draft } from '../src/shared/journal.ts';

describe('the journal', () => {
  it('keeps the day at the table, in the evening too', () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dayOf(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });

  it('says a day in words, the same in every time zone', () => {
    expect(dayText('2026-12-22', 'it')).toBe('22 dicembre 2026');
    expect(dayText('2026-12-22', 'en')).toBe('December 22, 2026');
  });

  it('cuts a text of many words or of many lines', () => {
    expect(isLong('The mill burnt down.\nThey fled.')).toBe(false);
    expect(isLong('a'.repeat(501))).toBe(true);
    expect(isLong('a\n'.repeat(6))).toBe(true);
  });

  it('knows when leaving would lose something', () => {
    const empty: Draft = { id: 'note_1', title: '', date: '2026-12-22', text: '', from: null };
    expect(isTouched(empty)).toBe(false);
    expect(isTouched({ ...empty, date: '2026-12-21' })).toBe(false);
    expect(isTouched({ ...empty, text: 'The mill' })).toBe(true);
    const from = { title: 'Mill', date: '2026-12-22', text: 'Burnt.' };
    expect(isTouched({ id: 'note_1', ...from, from })).toBe(false);
    expect(isTouched({ id: 'note_1', ...from, text: '', from })).toBe(true);
  });
});
