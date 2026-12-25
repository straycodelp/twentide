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

interface FieldProps {
  readonly arms: Arms
  readonly outline: string
  /** The outline's width and height: the pattern is drawn on 24 by 24 and stretched to it. */
  readonly height: number
  readonly className: string
  /** The share of the arms still in colour, from the top; the rest is faded. All of it when absent. */
  readonly kept?: number | undefined
  /** Fills a box of other proportions than the outline's, instead of being fitted inside it. */
  readonly stretched?: boolean | undefined
}

/** The arms inside an outline. */
function Field({ arms, outline, height, className, kept, stretched }: FieldProps) {
  const { t } = useI18n();
  const clip = useId();
  const level = useId();
  const faded = kept !== undefined && kept < 1;
  const colours = (
    <>
      <rect width="24" height={height} fill={`var(--arms-${arms.colour})`} />
      <g fill={`var(--arms-${arms.second})`} transform={`scale(1 ${height / 24})`}>
        {PATTERN_SHAPES[arms.pattern]}
      </g>
    </>
  );
  return (
    <svg viewBox={`0 0 24 ${height}`} preserveAspectRatio={stretched ? 'none' : undefined} className={className} role="img" aria-label={t('arms.described', { colour: t(`colour.${arms.colour}`), second: t(`colour.${arms.second}`), pattern: t(`pattern.${arms.pattern}`) })}>
      <clipPath id={clip}>
        <path d={outline} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {faded ? (
          <>
            <rect width="24" height={height} fill="var(--hole)" />
            <g opacity="0.28">{colours}</g>
            <clipPath id={level}>
              <rect width="24" height={height * Math.max(0, kept)} />
            </clipPath>
            <g clipPath={`url(#${level})`}>{colours}</g>
          </>
        ) : (
          colours
        )}
      </g>
      <path d={outline} fill="none" stroke="var(--muted-foreground)" strokeWidth="1" />
    </svg>
  );
}

export function Mark({ arms, className, kept }: { readonly arms: Arms, readonly className?: string | undefined, readonly kept?: number | undefined }) {
  const { appearance } = useAppearance();
  return <Field arms={arms} outline={SHAPES[drawingsOf(appearance).mark]} height={24} className={cn('size-7 shrink-0', className)} kept={kept} />;
}

const BANNER = 'M0 0H24V34L12 27L0 34Z';

/** Where a character is introduced: the sheet's head, a card, the preview of the choices. */
const EMBLEMS = {
  head: { mark: 'size-12', banner: 'h-17 w-12', hang: '-mt-5 self-start' },
  card: { mark: 'size-10', banner: 'h-14 w-10', hang: '-mt-4 self-start' },
  preview: { mark: 'size-14', banner: 'h-17 w-12', hang: '' },
  // A row of the DM's characters: it follows the room of the list, wide or narrow.
  row: { mark: 'size-9 @xl:size-14', banner: 'h-14 w-8.5 @xl:h-28 @xl:w-17 [&>path]:[vector-effect:non-scaling-stroke]', hang: 'self-start' },
} as const;

export function Emblem({ arms, at, kept }: { readonly arms: Arms, readonly at: keyof typeof EMBLEMS, readonly kept?: number | undefined }) {
  const { appearance } = useAppearance();
  const size = EMBLEMS[at];
  if (drawingsOf(appearance).head === 'mark') return <Mark arms={arms} className={size.mark} kept={kept} />;
  return <Field arms={arms} outline={BANNER} height={34} className={cn('shrink-0', size.banner, size.hang)} kept={kept} stretched={at === 'row'} />;
}
