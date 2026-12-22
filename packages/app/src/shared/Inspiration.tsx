import { Clock, Sparkle } from 'lucide-react';
import { grantsInspiration, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import { useAsked } from './asked-context.ts';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

/**
 * Heroic Inspiration as the paper sheet has it: a box of its own with a four-pointed mark, filled while the character
 * has it. It opens on what can be done: use it, give it (the DM), take it (a feature) or ask for it.
 */
export function Inspiration({ character, sheet, send, disabled, isDm, className }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  /** Without it, the box only shows. */
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly isDm: boolean
  readonly className: string
}) {
  const { t } = useI18n();
  const { rules } = useContent();
  const waiting = useAsked('gainInspiration', { character: character.id }) !== undefined;
  const has = character.inspiration > 0;
  const itself = grantsInspiration(rules, sheet, 'turnStart');
  const action = has ? 'use' : isDm ? 'give' : itself ? 'take' : 'ask';
  return (
    <Popover
      title={t('play.inspiration')}
      align="end"
      className="flex"
      trigger={({ toggle }) => (
        <button type="button" onClick={toggle} aria-label={t(has ? 'inspiration.has' : 'inspiration.none')} className={cn(className, 'flex min-h-20 w-full flex-col items-center justify-center gap-1', has && 'border-primary/60 bg-primary/10')}>
          <span className="text-sm leading-tight text-muted-foreground">{t('inspiration.box')}</span>
          {waiting && !has ? <Clock className="size-8 text-pending" aria-hidden /> : <Sparkle className={cn('size-8', has ? 'fill-primary text-primary' : 'text-muted-foreground')} aria-hidden />}
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-muted-foreground">{t(`inspiration.${action}Hint`)}</p>
          {waiting && !has ? (
            <p className="m-0 text-sm text-pending" role="status">{t('inspiration.asked')}</p>
          ) : send && (
            <Btn variant="primary" disabled={disabled} onClick={() => { send(has ? 'useInspiration' : 'gainInspiration', { character: character.id }); close(); }}>
              {t(`inspiration.${action}`)}
            </Btn>
          )}
        </div>
      )}
    </Popover>
  );
}
