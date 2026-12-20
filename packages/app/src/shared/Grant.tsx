// What a character is granted besides what it chose: finding a feat, a feature or a trait, with a note. The DM grants it;
// a player asks for it.
import { useState } from 'react';
import { GRANTED_KINDS, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { EntryPicker } from './EntryPicker.tsx';
import { useRepairMode } from './repair-context.ts';
import type { Send } from './Play.tsx';

const MAX_NOTE = 500;

export function GrantButton({ character, sheet, send, disabled }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { builtIn, featureOrigin, nameOf } = useContent();
  const asking = useRepairMode() === 'ask';
  const [open, setOpen] = useState(false);
  const [entry, setEntry] = useState('');
  const [note, setNote] = useState('');
  const held = new Set([...sheet.features, ...sheet.traits, ...sheet.feats]);
  /** Features of different classes share names, so the class and level are told apart. */
  const label = (id: string): string => {
    const origin = featureOrigin(id);
    return origin === null ? nameOf(id, locale) : t('grant.of', { name: nameOf(id, locale), class: nameOf(origin.class, locale), level: String(origin.level) });
  };
  const close = (): void => {
    setOpen(false);
    setNote('');
  };
  const grant = (): void => {
    const text = note.trim();
    send('grantEntry', { character: character.id, entry, ...(text !== '' && { note: text }) });
    close();
  };
  return (
    <>
      <Btn size="sm" variant="outline" className="mb-3" disabled={disabled} onClick={() => setOpen(true)}>
        {t(asking ? 'grant.askButton' : 'grant.button')}
      </Btn>
      <Overlay open={open} onClose={close} title={t(asking ? 'grant.askTitle' : 'grant.title', { name: character.name })}>
        <div className="mx-auto flex max-w-md flex-col gap-3">
          <p className="m-0 text-sm text-muted-foreground">{t(asking ? 'grant.askHint' : 'grant.hint')}</p>
          <EntryPicker label={t('grant.search')} kinds={GRANTED_KINDS} value={entry} onChange={setEntry} accepts={(id) => !held.has(id) && !builtIn(id)} labelOf={label} />
          <input type="text" maxLength={MAX_NOTE} className="w-full" aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <Btn variant="primary" disabled={disabled || entry === ''} onClick={grant}>
            {t(asking ? 'grant.askConfirm' : 'grant.confirm')}
          </Btn>
        </div>
      </Overlay>
    </>
  );
}
