// A pencil beside a stored value: the DM corrects it, a player asks the DM to. One recorded command, `correct`.
import { Clock, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useAsked } from './asked-context.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn, IconBtn, Popover } from '../ui/kit.tsx';
import { useEditing } from './editing-context.ts';
import type { Send } from './Play.tsx';
import { useRepairMode } from './repair-context.ts';

interface Props {
  readonly character: string
  /** The value's name, as the button says it ("Correct Arcana"). */
  readonly name: string
  /** What `correct` needs besides the character and the value: the field and where in it. */
  readonly field: Readonly<Record<string, unknown>>
  readonly current: number
  readonly min: number
  readonly max: number
  /** A counter moves by the difference from what the author saw; a written value is set. */
  readonly counter?: boolean
  readonly send: Send | undefined
  readonly disabled?: boolean | undefined
  /** Shown without Edit too: what is changed in the middle of play. */
  readonly always?: boolean
}

export function CorrectValue({ character, name, field, current, min, max, counter = true, send, disabled, always = false }: Props) {
  const { t } = useI18n();
  const mode = useRepairMode();
  const editing = useEditing();
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [asked, setAsked] = useState(false);
  const waiting = useAsked('correct', field);
  if (!send || (!editing && !always)) return null;
  const number = Number(typed);
  const valid = typed.trim() !== '' && Number.isInteger(number) && number >= min && number <= max;
  const submit = (): void => {
    const text = note.trim();
    send('correct', { character, ...field, ...(counter ? { from: current, to: number } : { value: number }), ...(text !== '' && { note: text }) });
    setTyped('');
    setNote('');
    setAsked(mode === 'ask');
  };
  const label = t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name });
  return (
    <Popover
      label={label}
      align="end"
      trigger={({ toggle }) => (
        <IconBtn label={label} className="size-9" disabled={disabled} onClick={() => { setAsked(false); toggle(); }}>
          {waiting ? <Clock className="size-4 text-pending" aria-label={t('ui.waiting')} /> : <Pencil className="size-4" />}
        </IconBtn>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-3">
          <h4 className="m-0 font-serif text-lg font-semibold">{name}</h4>
          <p className="m-0 text-sm text-muted-foreground">{t('correct.now', { value: current })}</p>
          <input type="number" inputMode="numeric" min={min} max={max} className="h-11 rounded-md border border-border bg-background px-3 text-foreground" aria-label={t('explain.value')} placeholder={String(current)} value={typed} onChange={(e) => setTyped(e.target.value)} />
          <input type="text" maxLength={500} className="h-11 rounded-md border border-border bg-background px-3 text-foreground" aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Btn variant="primary" disabled={!valid} onClick={() => { submit(); if (mode === 'correct') close(); }}>
              {label}
            </Btn>
            <Btn variant="outline" onClick={close}>{t('common.cancel')}</Btn>
          </div>
          {asked && <p className="m-0 text-sm text-muted-foreground" role="status">{t('explain.asked')}</p>}
        </div>
      )}
    </Popover>
  );
}
