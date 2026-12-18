// A character's arms: the theme gives the outline and the shades, the character the two colours and the pattern.
import { useId, type ReactNode } from 'react';
import type { Arms, Pattern } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { drawingsOf, useAppearance } from '../theme/appearance.tsx';
import { cn } from './cn.ts';
import { SHAPES } from './shapes.ts';

const PATTERN_SHAPES: Readonly<Record<Pattern, ReactNode>> = {
  chevron: <path d="M0 19L12 8L24 19V25L12 14L0 25Z" />,
  bend: <path d="M0 0H7L24 17V24H17L0 7Z" />,
  pale: <path d="M8 0H16V24H8Z" />,
  quarter: <path d="M0 0H12V12H0ZM12 12H24V24H12Z" />,
  fess: <path d="M0 8H24V15H0Z" />,
  saltire: <path d="M0 3L3 0L12 9L21 0L24 3L15 12L24 21L21 24L12 15L3 24L0 21L9 12Z" />,
  pile: <path d="M4 0H20L12 19Z" />,
  plain: null,
};

export function Mark({ arms, className }: { readonly arms: Arms, readonly className?: string | undefined }) {
  const { t } = useI18n();
  const { appearance } = useAppearance();
  const clip = useId();
  const shape = SHAPES[drawingsOf(appearance).mark];
  return (
    <svg viewBox="0 0 24 24" className={cn('size-7 shrink-0', className)} role="img" aria-label={t('arms.described', { colour: t(`colour.${arms.colour}`), second: t(`colour.${arms.second}`), pattern: t(`pattern.${arms.pattern}`) })}>
      <clipPath id={clip}>
        <path d={shape} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="24" height="24" fill={`var(--arms-${arms.colour})`} />
        <g fill={`var(--arms-${arms.second})`}>{PATTERN_SHAPES[arms.pattern]}</g>
      </g>
      <path d={shape} fill="none" stroke="var(--muted-foreground)" strokeWidth="1" />
    </svg>
  );
}
