// The level of a sheet that is being edited, and the way to change it: the DM adds or removes one, a player asks for one.
import { useState } from 'react';
import type { Character } from '@twentide/core';
import { useI18n } from '../../i18n/index.ts';
import { ConfirmButton } from '../../ui/ConfirmButton.tsx';
import { Btn, Overlay } from '../../ui/kit.tsx';
import { useContent } from '../content-context.ts';
import type { Send } from '../Play.tsx';
import { useRepairMode } from '../repair-context.ts';

const MAX_LEVEL = 20;

export function LevelControl({ character, send, disabled }: { readonly character: Character, readonly send: Send | undefined, readonly disabled?: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf, rules } = useContent();
  const mode = useRepairMode();
  const [open, setOpen] = useState(false);
  const live = (id: string): string => rules.resolve(id) ?? id;
  const held = character.classes.map((c) => live(c.class));
  // A class no pack has any more stays in the list, so that its levels can be taken away.
  const classes = [...new Set([...idsOfKind('class'), ...held])];
  const [cls, setCls] = useState(held[0] ?? '');
  const total = character.classes.reduce((sum, c) => sum + c.levels, 0);
  const has = held.includes(cls);
  const add = t(mode === 'ask' ? 'player.askLevel' : 'dm.chars.addLevel');
  const change = (type: 'gainLevel' | 'removeLevel'): void => {
    send?.(type, { character: character.id, class: cls });
    setOpen(false);
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <strong className="font-serif text-xl">{t('sheet.level', { level: total })}</strong>
      {send && (
        <Btn size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
          {t(mode === 'ask' ? 'player.askLevel' : 'level.up')}
        </Btn>
      )}
      <Overlay open={open} onClose={() => setOpen(false)} title={t('sheet.level', { level: total })}>
        <div className="flex flex-col gap-4">
          <label className="m-0">
            {t('dm.chars.class')}
            <select value={cls} onChange={(e) => setCls(e.target.value)}>
              {classes.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id, locale)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            {mode === 'correct' && (
              <ConfirmButton variant="outline" size="md" disabled={disabled || !has || total <= 1} label={t('dm.chars.removeLevel')} question={t('dm.chars.confirmRemoveLevel', { name: nameOf(cls, locale) })} onConfirm={() => change('removeLevel')} />
            )}
            <Btn variant="primary" disabled={disabled || total >= MAX_LEVEL} onClick={() => change('gainLevel')}>
              {add}
            </Btn>
          </div>
        </div>
      </Overlay>
    </div>
  );
}
