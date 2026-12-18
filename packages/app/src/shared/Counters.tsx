// The counters of limited uses: pips for a few, an amount for a pool.
import { useState } from 'react';
import { overrideKeys, type ResourceSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Pips, SectionTitle } from '../ui/kit.tsx';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import { Explain } from './Explain.tsx';
import { pipClick } from './pips.ts';
import { NAME, typed, type PlayProps } from './Play.tsx';

/** A counter larger than this is a pool: it is moved by an amount. */
const MAX_PIPS = 6;

export function Counters({ character, sheet, send, disabled }: PlayProps) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const force = disabled ? undefined : send;
  // A use that casts a spell is shown with the spell.
  const shown = sheet.resources.filter((r) => r.spell === undefined);
  if (shown.length === 0) return null;
  return (
    <div>
      <SectionTitle>{t('play.resources')}</SectionTitle>
      <div className="flex flex-col gap-2">
        {shown.map((r) => {
          const record = character.resources[r.id];
          const filled = r.fills === 'play';
          // A counter past a maximum lowered since counts as at it, as the table counts it.
          const left = filled ? Math.min(record?.held ?? 0, r.max) : Math.max(0, r.max - (record?.used ?? 0));
          const name = resourceName(t, (id) => nameOf(id, locale), r);
          const move = (type: 'useResource' | 'restoreResource', amount: number): void => send(type, { character: character.id, resource: r.id, amount });
          return (
            <div key={r.id} role="group" aria-label={name} className="flex flex-col gap-1 rounded-md border border-border px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <Explain character={character} sheet={sheet} title={name} overrideKey={overrideKeys.resource(r.id)} send={force} className={NAME}>
                  {name}
                </Explain>
                <span className="flex items-center gap-1">
                  <span className="font-serif text-xl font-semibold tabular-nums">{left}</span>
                  <span className="text-muted-foreground">/ {r.max}</span>
                  {!filled && <CorrectValue character={character.id} name={t('play.usesSpent', { name })} field={{ field: 'resourceUsed', resource: r.id }} current={record?.used ?? 0} min={0} max={r.max} send={send} disabled={disabled} />}
                </span>
              </div>
              {filled && <span className="text-sm text-muted-foreground">{t('counters.filled')}</span>}
              {r.max <= MAX_PIPS ? (
                <Few name={name} resource={r} left={left} move={move} disabled={disabled} />
              ) : (
                <Pool resource={r} left={left} move={move} disabled={disabled} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface ControlProps {
  readonly resource: ResourceSheet
  readonly left: number
  readonly move: (type: 'useResource' | 'restoreResource', amount: number) => void
  readonly disabled: boolean | undefined
}

function Few({ name, resource, left, move, disabled }: ControlProps & { readonly name: string }) {
  const used = resource.max - left;
  // One command for the whole click, so it is taken back as one.
  const toggle = (index: number): void => {
    const change = pipClick(index, resource.max, used);
    if (change !== 0) move(change > 0 ? 'useResource' : 'restoreResource', Math.abs(change));
  };
  return <Pips label={name} max={resource.max} used={used} {...(!disabled && { onToggle: toggle })} />;
}

function Pool({ resource, left, move, disabled }: ControlProps) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  // Nothing typed moves one point.
  const amount = value.trim() === '' ? 1 : typed(value, 1, resource.max);
  const act = (type: 'useResource' | 'restoreResource'): void => {
    if (amount === null) return;
    move(type, amount);
    setValue('');
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        className="h-9 w-20 rounded-md border border-border bg-background px-2 text-foreground"
        type="number"
        inputMode="numeric"
        min={1}
        max={resource.max}
        aria-label={t('play.amount')}
        placeholder="1"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Btn size="sm" variant="outline" disabled={disabled || amount === null || amount > left} onClick={() => act('useResource')}>
        {t('counters.spend')}
      </Btn>
      <Btn size="sm" variant="outline" disabled={disabled || amount === null || left >= resource.max} onClick={() => act('restoreResource')}>
        {t(resource.fills === 'play' ? 'counters.gain' : 'counters.giveBack')}
      </Btn>
    </div>
  );
}
