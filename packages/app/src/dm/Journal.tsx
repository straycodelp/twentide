// The DM's journal: entries written after or during a session, private until each is revealed.
import { Eye, EyeOff, NotebookPen, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { MAX_NAME, MAX_TEXT, noteOf, notesOf, type DmView, type Note } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { noteId } from '../ids.ts';
import { dayOf, isTouched, type Draft } from '../shared/journal.ts';
import { NoteCard } from '../shared/NoteCard.tsx';
import { cn } from '../ui/cn.ts';
import { ConfirmButton, ConfirmDialog } from '../ui/ConfirmButton.tsx';
import { Btn, EmptyState, PageHeader, Panel, Switch, Warning } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';

const newDraft = (): Draft => ({ id: noteId(), title: '', date: dayOf(new Date()), text: '', from: null });
const draftOf = ({ id, title, date, text }: Note): Draft => ({ id, title, date, text, from: { title, date, text } });

function Editor({ draft, revealed, run, onDraft }: {
  readonly draft: Draft
  readonly revealed: boolean
  readonly run: Run
  readonly onDraft: (draft: Draft | null) => void
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const title = draft.title.trim();
  const save = async (): Promise<void> => {
    setBusy(true);
    const saved = await run('writeNote', { id: draft.id, title, date: draft.date, text: draft.text });
    setBusy(false);
    if (saved) onDraft(null);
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
  const [asking, setAsking] = useState(false);
  const Shown = note.revealed ? Eye : EyeOff;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-2">
      <Shown className={cn('size-4 shrink-0', note.revealed ? 'text-success' : 'text-muted-foreground')} aria-hidden />
      <div className="min-w-52 flex-1">
        <Switch checked={note.revealed === true} label={t('journal.revealToPlayers')} onChange={(on) => (on ? setAsking(true) : void run('hideNote', { id: note.id }))} />
      </div>
      <div className="flex gap-2">
        <Btn size="sm" variant="outline" onClick={onEdit}>
          <Pencil className="size-4" aria-hidden /> {t('journal.edit')}
        </Btn>
        <ConfirmButton label={t('journal.remove')} question={t('journal.removeConfirm', { title: note.title })} onConfirm={() => void run('removeNote', { id: note.id })} />
      </div>
      {/* What was read cannot be taken back. */}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} label={t('journal.reveal')} question={t('journal.revealConfirm', { title: note.title })} onConfirm={() => void run('revealNote', { id: note.id })} />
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
  if (draft !== null) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t(draft.from === null ? 'journal.new' : 'journal.editTitle')} />
        <Editor draft={draft} revealed={noteOf(view.state, draft.id)?.revealed === true} run={run} onDraft={onDraft} />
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
        <div className="flex flex-col gap-3">
          {notes.map((note) => (
            <NoteCard key={note.id} note={note}>
              <Actions note={note} run={run} onEdit={() => onDraft(draftOf(note))} />
            </NoteCard>
          ))}
        </div>
      )}
    </div>
  );
}
