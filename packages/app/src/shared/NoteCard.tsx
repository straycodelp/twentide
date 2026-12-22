// An entry of the journal: its day and title, and its text once opened.
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import type { NoteText } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { dayText } from './journal.ts';

export function NoteCard({ note, open, onToggle, badge, children }: {
  readonly note: NoteText
  readonly open: boolean
  readonly onToggle: () => void
  readonly badge?: ReactNode
  /** Under the text of an open entry. */
  readonly children?: ReactNode
}) {
  const { t, locale } = useI18n();
  return (
    <li className="note rounded-md border border-border">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full flex-wrap items-center gap-2 border-0 bg-transparent px-3 text-left text-foreground">
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{note.title}</span>
          <span className="block text-sm text-muted-foreground">{dayText(note.date, locale)}</span>
        </span>
        {badge}
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-border p-3">
          <p className="m-0 leading-relaxed break-words whitespace-pre-wrap">{note.text || t('journal.noText')}</p>
          {children}
        </div>
      )}
    </li>
  );
}
