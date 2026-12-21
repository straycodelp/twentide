// What a table does to a character most: damage, healing, temporary hit points, rests. Each asks in a dialog.
import { BedDouble, Coffee, Heart, Shield, Swords, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { concentrationDc, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Overlay, Warning } from '../ui/kit.tsx';
import { SaveDialog } from './Concentration.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

const MAX_AMOUNT = 100_000;
const STEPS = [1, 5, 10, -1] as const;

type Mode = 'damage' | 'heal' | 'temp' | 'short' | 'long';

const ACTIONS: readonly { readonly id: Mode, readonly icon: LucideIcon, readonly tone?: string }[] = [
  { id: 'damage', icon: Swords, tone: 'text-error' },
  { id: 'heal', icon: Heart, tone: 'text-success' },
  { id: 'temp', icon: Shield },
  { id: 'short', icon: Coffee },
  { id: 'long', icon: BedDouble },
];

const COMMANDS: Readonly<Record<'damage' | 'heal' | 'temp', string>> = { damage: 'applyDamage', heal: 'heal', temp: 'setTempHp' };

interface Props {
  readonly character: Character
  /** Hit point maximum with its bonus. */
  readonly max: number | null
  readonly send: Send
  readonly disabled?: boolean | undefined
}

export function QuickActions({ character, max, send, disabled }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode | null>(null);
  // The damage that asks for a concentration save, until it is made or set aside.
  const [hit, setHit] = useState<number | null>(null);
  const label = (id: Mode): string => t(id === 'temp' ? 'qa.temp' : id === 'damage' ? 'play.damage' : id === 'heal' ? 'play.heal' : id === 'short' ? 'play.shortRest' : 'play.longRest');
  const close = (): void => setMode(null);
  return (
    <>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            type="button"
            disabled={disabled}
            onClick={() => setMode(a.id)}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-border bg-secondary px-1 py-1.5 text-center text-sm leading-tight font-medium text-foreground hover:border-primary/60 disabled:opacity-50"
          >
            <a.icon className={cn('size-5', a.tone)} aria-hidden />
            <span className="text-balance">{label(a.id)}</span>
          </button>
        ))}
      </div>
      {(mode === 'damage' || mode === 'heal' || mode === 'temp') && (
        <AmountDialog character={character} max={max} mode={mode} title={label(mode)} send={send} onClose={close} onHit={setHit} />
      )}
      {hit !== null && <SaveDialog character={character} dc={concentrationDc(hit)} send={send} disabled={disabled} onClose={() => setHit(null)} />}
      {(mode === 'short' || mode === 'long') && <RestDialog character={character} mode={mode} title={label(mode)} send={send} onClose={close} />}
    </>
  );
}

function AmountDialog({ character, max, mode, title, send, onClose, onHit }: {
  readonly character: Character
  readonly max: number | null
  readonly mode: 'damage' | 'heal' | 'temp'
  readonly title: string
  readonly send: Send
  readonly onClose: () => void
  /** Damage that leaves a concentrating character standing. */
  readonly onHit: (amount: number) => void
}) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const [amount, setAmount] = useState(0);
  const current = max === null ? null : Math.max(0, max - character.hp.damage);
  const [critical, setCritical] = useState(false);
  const down = mode === 'damage' && current === 0;
  const falls = current !== null && amount > 0 && amount >= current + character.hp.temp;
  const apply = (): void => {
    if (amount > 0) send(COMMANDS[mode], { character: character.id, amount, ...(down && critical && { critical: true }) });
    if (mode === 'damage' && amount > 0 && character.concentration && !falls) onHit(amount);
    onClose();
  };
  return (
    <Overlay open onClose={onClose} title={`${title} · ${character.name}`}>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {current !== null && max !== null && (
          <p className="m-0 text-center text-sm text-muted-foreground">
            {t('party.hp', { current, max })}
            {character.hp.temp > 0 ? ` · ${t('party.temp', { n: character.hp.temp })}` : ''}
          </p>
        )}
        <input
          type="number"
          inputMode="numeric"
          autoFocus
          min={1}
          max={MAX_AMOUNT}
          aria-label={t('play.amount')}
          value={amount || ''}
          placeholder="0"
          onChange={(e) => setAmount(Math.max(0, Math.min(MAX_AMOUNT, Math.trunc(Number(e.target.value)))))}
          onKeyDown={(e) => e.key === 'Enter' && apply()}
          className="h-20 w-full rounded-lg border border-border bg-background text-center font-serif text-5xl font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        <div className="grid grid-cols-4 gap-2">
          {STEPS.map((d) => (
            <Btn key={d} variant="outline" onClick={() => setAmount((v) => Math.max(0, v + d))}>
              {d > 0 ? `+${d}` : '−1'}
            </Btn>
          ))}
        </div>
        {down && (
          <label className="m-0 flex min-h-11 flex-row items-center gap-3 text-base">
            <input type="checkbox" className="size-5" checked={critical} onChange={(e) => setCritical(e.target.checked)} />
            {t('death.critical')}
          </label>
        )}
        {mode === 'damage' && character.concentration && (
          <Warning>
            {falls
              ? t('qa.concentrationEnds', { spell: nameOf(character.concentration.spell, locale) })
              : t('qa.concentration', { spell: nameOf(character.concentration.spell, locale), dc: concentrationDc(amount) })}
          </Warning>
        )}
        {mode === 'damage' && character.hp.temp > 0 && <p className="m-0 text-sm text-muted-foreground">{t('qa.tempFirst')}</p>}
        {mode === 'temp' && <p className="m-0 text-sm text-muted-foreground">{t('qa.tempNoStack')}</p>}
        <Btn variant={mode === 'damage' ? 'danger' : mode === 'heal' ? 'success' : 'primary'} disabled={amount === 0} onClick={apply} className="min-h-14 text-lg">
          {t('qa.apply')}
        </Btn>
      </div>
    </Overlay>
  );
}

function RestDialog({ character, mode, title, send, onClose }: {
  readonly character: Character
  readonly mode: 'short' | 'long'
  readonly title: string
  readonly send: Send
  readonly onClose: () => void
}) {
  const { t } = useI18n();
  return (
    <Overlay open onClose={onClose} title={`${title} · ${character.name}`}>
      <div className="mx-auto flex max-w-md flex-col gap-3 text-base leading-relaxed">
        <p className="m-0">{t(mode === 'short' ? 'qa.shortRest' : 'qa.longRest')}</p>
        <Btn
          variant="primary"
          className="min-h-14"
          onClick={() => {
            send(mode === 'short' ? 'shortRest' : 'longRest', { character: character.id });
            onClose();
          }}
        >
          {t(mode === 'short' ? 'qa.finishShort' : 'qa.finishLong')}
        </Btn>
      </div>
    </Overlay>
  );
}
