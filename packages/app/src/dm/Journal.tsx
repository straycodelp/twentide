// The DM's journal: entries written after or during a session, private until each is revealed.
import { Eye, EyeOff, NotebookPen, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { MAX_NAME, MAX_TEXT, noteOf, notesOf, type DmView, type Note } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { noteId } from '../ids.ts';
import { dayOf, isTouched, type Draft } from '../shared/journal.ts';
import { NoteCard } from '../shared/NoteCard.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Badge, Btn, EmptyState, PageHeader, Panel, Warning } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';

const newDraft = (): Draft => ({ id: noteId(), title: '', date: dayOf(new Date()), text: '', from: null });
const draftOf = ({ id, title, date, text }: Note): Draft => ({ id, title, date, text, from: { title, date, text } });

function Editor({ draft, revealed, run, onDraft, onSaved }: {
  readonly draft: Draft
  readonly revealed: boolean
  readonly run: Run
  readonly onDraft: (draft: Draft | null) => void
  readonly onSaved: () => void
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const title = draft.title.trim();
  const save = async (): Promise<void> => {
    setBusy(true);
    const saved = await run('writeNote', { id: draft.id, title, date: draft.date, text: draft.text });
    setBusy(false);
    if (saved) onSaved();
  };
  return (
    <Panel className="p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {/* What is typed while the table answers would be lost with the form. */}
        <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          {revealed && <Warning>{t('journal.revealedWarning')}</Warning>}
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <label className={LABEL}>
              {t('journal.entryTitle')}
              <input className="text-foreground" value={draft.title} maxLength={MAX_NAME} onChange={(e) => onDraft({ ...draft, title: e.target.value })} autoFocus />
            </label>
            <label className={LABEL}>
              {t('journal.date')}
              <input className="text-foreground" type="date" min="1900-01-01" max="9999-12-31" required value={draft.date} onChange={(e) => onDraft({ ...draft, date: e.target.value })} />
            </label>
          </div>
          <label className={LABEL}>
            {t('journal.text')}
            <textarea className="leading-relaxed text-foreground" rows={14} value={draft.text} maxLength={MAX_TEXT} onChange={(e) => onDraft({ ...draft, text: e.target.value })} />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            {isTouched(draft) ? (
              <ConfirmButton size="md" label={t('journal.discard')} question={t('journal.discardConfirm')} onConfirm={() => onDraft(null)} />
            ) : (
              <Btn variant="outline" onClick={() => onDraft(null)}>
                {t('common.cancel')}
              </Btn>
            )}
            <Btn type="submit" variant="primary" disabled={title === '' || draft.date === ''}>
              {t('common.save')}
            </Btn>
          </div>
        </fieldset>
      </form>
    </Panel>
  );
}

function Actions({ note, run, onEdit }: { readonly note: Note, readonly run: Run, readonly onEdit: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Btn size="sm" variant="outline" onClick={onEdit}>
        <Pencil className="size-4" aria-hidden /> {t('journal.edit')}
      </Btn>
      {note.revealed ? (
        <Btn size="sm" variant="outline" onClick={() => void run('hideNote', { id: note.id })}>
          <EyeOff className="size-4" aria-hidden /> {t('journal.hide')}
        </Btn>
      ) : (
        <ConfirmButton label={t('journal.reveal')} question={t('journal.revealConfirm', { title: note.title })} onConfirm={() => void run('revealNote', { id: note.id })}>
          <Eye className="size-4" aria-hidden /> {t('journal.reveal')}
        </ConfirmButton>
      )}
      <ConfirmButton label={t('journal.remove')} question={t('journal.removeConfirm', { title: note.title })} onConfirm={() => void run('removeNote', { id: note.id })} />
    </div>
  );
}

export function Journal({ view, run, draft, onDraft }: {
  readonly view: DmView
  readonly run: Run
  /** The entry being written, null for none. */
  readonly draft: Draft | null
  readonly onDraft: (draft: Draft | null) => void
}) {
  const { t } = useI18n();
  const notes = notesOf(view.state);
  const [open, setOpen] = useState<string | null>(notes[0]?.id ?? null);
  if (draft !== null) {
    const saved = (): void => {
      setOpen(draft.id);
      onDraft(null);
    };
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t(draft.from === null ? 'journal.new' : 'journal.editTitle')} />
        <Editor draft={draft} revealed={noteOf(view.state, draft.id)?.revealed === true} run={run} onDraft={onDraft} onSaved={saved} />
      </div>
    );
  }
  const create = (
    <Btn variant="primary" onClick={() => onDraft(newDraft())}>
      <Plus className="size-4" aria-hidden /> {t('journal.new')}
    </Btn>
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('journal.title')} sub={t('journal.sub')} action={notes.length > 0 && create} />
      {notes.length === 0 ? (
        <EmptyState icon={<NotebookPen className="size-8" aria-hidden />} title={t('journal.none')} text={t('journal.noneText')} action={create} />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              open={open === note.id}
              onToggle={() => setOpen(open === note.id ? null : note.id)}
              badge={note.revealed ? <Badge tone="accent">{t('journal.revealed')}</Badge> : <Badge>{t('journal.private')}</Badge>}
            >
              <Actions note={note} run={run} onEdit={() => onDraft(draftOf(note))} />
            </NoteCard>
          ))}
        </ul>
      )}
    </div>
  );
}
