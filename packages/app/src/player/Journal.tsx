// The entries of the DM's journal that the players may read.
import { NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { byDay, type PlayerView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { NoteCard } from '../shared/NoteCard.tsx';
import { EmptyState, PageHeader } from '../ui/kit.tsx';

export function Journal({ journal }: { readonly journal: PlayerView['journal'] }) {
  const { t } = useI18n();
  const notes = byDay(Object.entries(journal).map(([id, note]) => ({ id, ...note })));
  const [open, setOpen] = useState<string | null>(notes[0]?.id ?? null);
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title={t('journal.title')} sub={t('journal.playerSub')} />
      {notes.length === 0 ? (
        <EmptyState icon={<NotebookPen className="size-8" aria-hidden />} title={t('journal.noneRevealed')} text="" />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {notes.map((note) => (
            <NoteCard key={note.id} note={note} open={open === note.id} onToggle={() => setOpen(open === note.id ? null : note.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}
