import { Star } from 'lucide-react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import type { Send } from './Play.tsx';

/** Heroic Inspiration in the header: pressed while the character has it. Without `send` it only shows. */
export function InspirationToggle({ character, send, disabled }: {
  readonly character: Character
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
}) {
  const { t } = useI18n();
  const has = character.inspiration > 0;
  if (!send && !has) return null;
  return (
    <button
      type="button"
      aria-pressed={has}
      disabled={!send || disabled}
      title={t('play.inspiration')}
      onClick={() => send?.(has ? 'useInspiration' : 'gainInspiration', { character: character.id })}
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full border bg-transparent px-3 text-sm font-medium',
        has ? 'border-primary bg-primary/15 text-foreground' : 'border-border text-muted-foreground',
      )}
    >
      <Star className={cn('size-4', has && 'fill-primary text-primary')} aria-hidden />
      <span className="max-sm:sr-only">{t('play.inspiration')}</span>
    </button>
  );
}
