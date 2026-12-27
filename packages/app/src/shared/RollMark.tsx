// The sign of advantage and disadvantage: a line under a skill, a badge on the corner of a number, and why in what it opens.
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { useContent } from './content-context.ts';
import type { RollMark } from './roll-mark.ts';

/** Up for advantage, down for disadvantage: the shape tells them apart, not a colour. */
function Arrow({ up, className }: { readonly up: boolean, readonly className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={cn('size-[0.7rem] shrink-0 fill-current', className)} aria-hidden>
      <path d={up ? 'M6 2 11 10H1z' : 'M6 10 1 2h10z'} />
    </svg>
  );
}

function useNames(): (ids: readonly string[]) => string {
  const { locale } = useI18n();
  const { nameOf } = useContent();
  return (ids) => ids.map((id) => nameOf(id, locale)).join(', ');
}

/** Under the name of a skill. */
export function RollLine({ mark }: { readonly mark: RollMark }) {
  const { t } = useI18n();
  const names = useNames();
  return (
    <span className="roll-line flex items-baseline gap-1.5 text-[0.8125rem] leading-snug font-medium">
      {mark.mode !== 'cancelled' && <Arrow up={mark.mode === 'advantage'} />}
      <span className="min-w-0 wrap-break-word">{t(`roll.${mark.mode}`, { why: names(mark.mode === 'advantage' ? mark.advantage : mark.disadvantage) })}</span>
    </span>
  );
}

/** On the corner of a number in a row with no room for a word; the number opens on the reason. */
export function RollCorner({ mark }: { readonly mark: RollMark }) {
  const { t } = useI18n();
  if (mark.mode === 'cancelled') return null;
  const name = t(`explain.${mark.mode}` as MessageKey);
  return (
    <span className="roll-corner absolute -top-2 -left-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background" role="img" aria-label={name} title={name}>
      <Arrow up={mark.mode === 'advantage'} />
    </span>
  );
}

/** At the top of what a number opens. */
export function RollTold({ mark }: { readonly mark: RollMark }) {
  const { t } = useI18n();
  const names = useNames();
  if (mark.mode !== 'cancelled') {
    return (
      <p className="roll-told m-0 flex items-baseline gap-1.5 text-sm">
        <Arrow up={mark.mode === 'advantage'} />
        <span><strong className="font-semibold">{t(`roll.with.${mark.mode}`)}</strong> · {names(mark[mark.mode])}</span>
      </p>
    );
  }
  return (
    <div className="roll-told flex flex-col gap-1 text-sm">
      <strong className="font-semibold">{t('roll.with.cancelled')}</strong>
      {(['advantage', 'disadvantage'] as const).map((mode) => (
        <span key={mode} className="flex items-baseline gap-1.5"><Arrow up={mode === 'advantage'} /><span>{t(`roll.${mode}`, { why: names(mark[mode]) })}</span></span>
      ))}
    </div>
  );
}
