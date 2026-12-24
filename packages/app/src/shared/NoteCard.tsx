// An entry of the journal as a card: its day, its title and its text, the start alone of a long one until it is asked for.
import { useState, type ReactNode } from 'react';
import type { NoteText } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Panel } from '../ui/kit.tsx';
import { dayText, isLong } from './journal.ts';

export function NoteCard({ note, children }: {
  readonly note: NoteText
  /** What can be done with it, at the foot of the card. */
  readonly children?: ReactNode
}) {
  const { t, locale } = useI18n();
  const [whole, setWhole] = useState(false);
  const long = isLong(note.text);
  return (
    <Panel className="note flex flex-col gap-2 p-5">
      <p className="m-0 text-sm text-muted-foreground">{dayText(note.date, locale)}</p>
      <h3 className="m-0 font-serif text-2xl font-semibold wrap-break-word">{note.title}</h3>
      {note.text !== '' && <p className={cn('m-0 max-w-prose leading-relaxed wrap-break-word whitespace-pre-wrap', long && !whole && 'line-clamp-6')}>{note.text}</p>}
      {long && (
        <Btn size="sm" variant="ghost" className="-ml-3 self-start" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {t(whole ? 'journal.less' : 'journal.whole')}
        </Btn>
      )}
      {children}
    </Panel>
  );
}
