import { Star } from 'lucide-react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import type { Send } from './Play.tsx';

/** Heroic Inspiration in the header, a star beside Edit: pressed while the character has it. Without `send` it only shows. */
export function InspirationToggle({ character, send, disabled }: {
  readonly character: Character
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
}) {
  const { t } = useI18n();
  const has = character.inspiration > 0;
  if (!send && !has) return null;
  return (
    <Btn
      size="sm"
      variant={has ? 'accent' : 'outline'}
      aria-pressed={has}
      aria-label={t('play.inspiration')}
      title={t('play.inspiration')}
      disabled={!send || disabled}
      onClick={() => send?.(has ? 'useInspiration' : 'gainInspiration', { character: character.id })}
      className={cn('w-9 px-0', has && 'bg-primary/15')}
    >
      <Star className={cn('size-4', has ? 'fill-primary text-primary' : 'text-muted-foreground')} aria-hidden />
    </Btn>
  );
}
