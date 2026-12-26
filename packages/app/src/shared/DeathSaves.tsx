// A character at 0 hit points: the death saves, their roll and stabilizing.
import { useState } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { FIELD } from '../ui/field.ts';
import { Badge, Btn, SectionTitle } from '../ui/kit.tsx';
import { CorrectValue } from './CorrectValue.tsx';
import { typed, type PlayProps } from './Play.tsx';

const SAVES = 3;
const MAX_BONUS = 30;

export function isDown(character: Character, sheet: DerivedSheet): boolean {
  return character.hp.damage >= sheet.hitPoints.max + character.hp.bonusMax;
}

export function DeathSaves({ character, sheet, send, disabled }: PlayProps) {
  const { t } = useI18n();
  const [roll, setRoll] = useState('');
  const [bonus, setBonus] = useState('');
  if (!isDown(character, sheet)) return null;
  const { successes, failures } = character.deathSaves;
  const dead = failures >= SAVES;
  const stable = !dead && successes >= SAVES;
  const natural = typed(roll, 1, 20);
  const extra = typed(bonus, -MAX_BONUS, MAX_BONUS);
  const badRoll = roll.trim() !== '' && natural === null;
  const badBonus = bonus.trim() !== '' && extra === null;
  const submit = (): void => {
    send('rollDeathSave', { character: character.id, ...(natural !== null && { roll: natural }), ...(extra !== null && { bonus: extra }) });
    setRoll('');
    setBonus('');
  };
  const rows = [
    { which: 'successes', label: t('death.successes'), count: successes, name: t('play.deathSuccesses'), fill: 'border-success bg-success' },
    { which: 'failures', label: t('death.failures'), count: failures, name: t('play.deathFailures'), fill: 'border-error bg-error' },
  ];
  return (
    <div>
      <SectionTitle action={(dead || stable) && <Badge tone={dead ? 'down' : 'success'}>{t(dead ? 'death.dead' : 'death.stable')}</Badge>}>{t('death.title')}</SectionTitle>
      {!dead && <p className="m-0 mb-2">{t('death.unconscious')}</p>}
      <div className="flex flex-col gap-2">
        {rows.map((r) => (
          <div key={r.which} className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="flex items-center gap-2">
              <span role="img" aria-label={t('death.marks', { label: r.label, n: Math.min(SAVES, r.count) })} className="flex gap-1.5">
                {Array.from({ length: SAVES }, (_, i) => (
                  <span key={i} className={cn('size-4 rounded-full border-2', i < r.count ? r.fill : 'border-muted-foreground')} />
                ))}
              </span>
              <CorrectValue always character={character.id} name={r.name} field={{ field: 'deathSaves', which: r.which }} current={r.count} min={0} max={SAVES} send={send} disabled={disabled} />
            </span>
          </div>
        ))}
        {!dead && !stable && (
          <div className="flex flex-wrap items-center gap-2">
            <input className={cn(FIELD, 'w-24 px-2', badRoll && 'border-error')} type="number" inputMode="numeric" min={1} max={20} aria-label={t('death.ownRoll')} title={t('death.ownRoll')} placeholder={t('play.ownRollShort')} value={roll} onChange={(e) => setRoll(e.target.value)} />
            <input className={cn(FIELD, 'w-24 px-2', badBonus && 'border-error')} type="number" inputMode="numeric" min={-MAX_BONUS} max={MAX_BONUS} aria-label={t('death.bonus')} title={t('death.bonus')} placeholder={t('death.bonusShort')} value={bonus} onChange={(e) => setBonus(e.target.value)} />
            <Btn variant="primary" disabled={disabled || badRoll || badBonus} onClick={submit}>
              {t(natural === null ? 'death.roll' : 'death.record')}
            </Btn>
            <Btn variant="outline" disabled={disabled} onClick={() => send('stabilize', { character: character.id })}>
              {t('death.stabilize')}
            </Btn>
            <span className="w-full text-sm text-muted-foreground">{t('play.rollHint')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
