// A combatant in the order as a player reads it: one line, with the numbers at its end.
import type { CSSProperties, ReactNode } from 'react';
import { bandOf } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { BAND_TEXT } from '../ui/health.ts';
import { Mark } from '../ui/mark.tsx';
import type { Fighter } from './Combat.tsx';
import { NameAndStates } from './StateSigns.tsx';

/** What stands for numbers a player is not given: how a monster looks, and temporary hit points. */
function Words({ fighter: { hp, band, down } }: { readonly fighter: Fighter }) {
  const { t } = useI18n();
  // Beside numbers only Bloodied is written: the rules act on it.
  const own = hp && bandOf(hp.left, hp.max) === 'bloodied' ? 'bloodied' : undefined;
  const shown = hp ? own : (band ?? (down === true ? 'down' : undefined));
  return (
    <>
      {shown && <span className={cn('text-[0.8125rem] font-semibold', BAND_TEXT[shown])}>{t(`fight.band.${shown}`)}</span>}
      {hp?.temp !== undefined && hp.temp > 0 && <span className="text-[0.8125rem] font-semibold text-muted-foreground">{t('party.temp', { n: hp.temp })}</span>}
    </>
  );
}

export function PlayerRow({ fighter: f, active, colour, initiative, roll }: {
  readonly fighter: Fighter
  readonly active: boolean
  /** The look of the turn, on the row that has it. */
  readonly colour: CSSProperties | undefined
  /** The field or the number, while the order is made; after, the number alone. */
  readonly initiative: ReactNode
  readonly roll: ReactNode
}) {
  const { t } = useI18n();
  const { ac, hp } = f;
  return (
    <li
      className={cn('fighter relative flex min-h-11 flex-wrap items-center gap-x-2 border-b border-l-4 border-b-border bg-card px-2.5 last:border-b-0 has-aria-[haspopup=dialog]:hover:bg-sunken has-aria-[haspopup=dialog]:active:bg-sunken', active ? 'active' : 'border-l-transparent')}
      style={colour}
      aria-current={active ? 'step' : undefined}
    >
      {initiative}
      {f.arms ? <Mark arms={f.arms} className="size-6.5" /> : <span className="size-6.5 shrink-0" aria-hidden />}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <NameAndStates fighter={f} />
        <Words fighter={f} />
      </div>
      {ac !== undefined && ac !== null && <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{t('fight.acShort', { n: ac })}</span>}
      {hp && (
        <span className={cn('min-w-15 shrink-0 text-right text-sm tabular-nums', BAND_TEXT[bandOf(hp.left, hp.max)])}>
          {t('fight.hpShort', { left: hp.left, max: hp.max })}
        </span>
      )}
      {roll}
    </li>
  );
}
