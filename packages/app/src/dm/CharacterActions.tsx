// What the DM does to the characters as a whole: buttons side by side, or on a phone a menu beside the main one.
import { Ellipsis, Plus } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import { useSmallScreen } from '../ui/useSmallScreen.ts';
import type { Run } from './desk.ts';
import { useGainLevels } from './GainLevels.tsx';
import { useGiveExperience } from './GiveExperience.tsx';
import { useImportCharacters } from './ImportCharacters.tsx';

export interface PartyAction {
  readonly icon: ReactNode
  readonly label: string
  readonly disabled?: boolean
  readonly start: () => void
  /** What it opens: it stays in the page when the menu it was picked from is gone. */
  readonly dialog: ReactNode
}

function Menu({ actions }: { readonly actions: readonly PartyAction[] }) {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Popover
      label={t('dm.chars.more')}
      align="end"
      trigger={({ open, toggle }) => (
        <Btn ref={button} variant="outline" aria-label={t('dm.chars.more')} aria-expanded={open} onClick={toggle}>
          <Ellipsis className="size-4" aria-hidden /> {t('nav.more')}
        </Btn>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-1">
          {actions.map(({ icon, label, disabled, start }) => (
            <Btn
              key={label}
              variant="ghost"
              className="w-full shrink justify-start text-left"
              disabled={disabled}
              onClick={() => {
                // A dialog gives the focus back to what had it, and this item goes with the menu.
                button.current?.focus();
                close();
                start();
              }}
            >
              {icon} {label}
            </Btn>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function CharacterActions({ characters, run, experience, onNew }: {
  readonly characters: readonly Character[]
  readonly run: Run
  /** The campaign counts experience points. */
  readonly experience: boolean
  readonly onNew: () => void
}) {
  const { t } = useI18n();
  const small = useSmallScreen();
  const give = useGiveExperience(characters, run);
  const gain = useGainLevels(characters, run, experience);
  const bring = useImportCharacters(run);
  const actions = [...(experience ? [give] : []), gain, bring];
  return (
    <div className="flex flex-wrap gap-2">
      {!small && actions.map(({ icon, label, disabled, start }) => (
        <Btn key={label} variant="outline" disabled={disabled} onClick={start}>
          {icon} {label}
        </Btn>
      ))}
      <Btn variant="primary" aria-label={t('dm.chars.new')} onClick={onNew}>
        <Plus className="size-4" aria-hidden /> {t(small ? 'dm.chars.newShort' : 'dm.chars.new')}
      </Btn>
      {small && <Menu actions={actions} />}
      {give.dialog}
      {gain.dialog}
      {bring.dialog}
    </div>
  );
}
