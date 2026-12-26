// What a table does to a character most: damage, healing and temporary hit points in the head of the sheet, rests in the
// overview. Each asks in a dialog.
import { BedDouble, Coffee, Heart, Shield, Swords, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { concentrationDc, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Overlay, Warning } from '../ui/kit.tsx';
import { SaveDialog } from './Concentration.tsx';
import { useContent } from './content-context.ts';
import { RestDialog } from './RestDialog.tsx';
import type { Send } from './Play.tsx';

const MAX_AMOUNT = 100_000;
const STEPS = [1, 5, 10, -1] as const;

export type HitPointMode = 'damage' | 'heal' | 'temp';
type Mode = HitPointMode | 'short' | 'long';

type Action = { readonly id: Mode, readonly icon: LucideIcon, readonly tone?: string };

const HIT_POINTS: readonly Action[] = [
  { id: 'damage', icon: Swords, tone: 'text-error' },
  { id: 'heal', icon: Heart, tone: 'text-success' },
  { id: 'temp', icon: Shield },
];
const RESTS: readonly Action[] = [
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
  /** The two rests, instead of what changes hit points. */
  readonly rests?: boolean
  /** A fight is on: a rest is still offered, and says so. */
  readonly fighting?: boolean
  /** Opened from elsewhere in the head: what was asked there, and how to say it is done. */
  readonly asked?: HitPointMode | null
  readonly onAsked?: (mode: HitPointMode | null) => void
}

const TILE = 'flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-secondary px-1 py-1 text-center text-sm leading-tight @max-[19rem]:flex-col @max-[19rem]:gap-0.5 font-medium text-foreground hover:border-primary/60 disabled:opacity-50';

const LABELS = { damage: 'play.damage', heal: 'play.heal', temp: 'qa.temp', short: 'play.shortRest', long: 'play.longRest' } as const;

/** Damage, healing and temporary hit points, side by side. */
export function HitPointButtons({ disabled, onAsk }: { readonly disabled: boolean | undefined, readonly onAsk: (mode: HitPointMode) => void }) {
  return <Buttons actions={HIT_POINTS} disabled={disabled} onPick={(mode) => onAsk(mode as HitPointMode)} />;
}

function Buttons({ actions, disabled, onPick }: { readonly actions: readonly Action[], readonly disabled: boolean | undefined, readonly onPick: (mode: Mode) => void }) {
  const { t } = useI18n();
  return (
    <div className={cn('@container grid gap-1.5', actions.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
      {actions.map((a) => (
        <button key={a.id} type="button" disabled={disabled} onClick={() => onPick(a.id)} className={TILE}>
          <a.icon className={cn('size-4.5 shrink-0', a.tone)} aria-hidden />
          <span className="text-balance">{t(LABELS[a.id])}</span>
        </button>
      ))}
    </div>
  );
}

export function QuickActions({ character, max, send, disabled, rests = false, asked = null, onAsked, fighting = false }: Props) {
  const { t } = useI18n();
  const [own, setMode] = useState<Mode | null>(null);
  const mode = own ?? asked;
  // The damage that asks for a concentration save, until it is made or set aside.
  const [hit, setHit] = useState<number | null>(null);
  const label = (id: Mode): string => t(LABELS[id]);
  const close = (): void => {
    setMode(null);
    onAsked?.(null);
  };
  return (
    <>
      <Buttons actions={rests ? RESTS : HIT_POINTS} disabled={disabled} onPick={setMode} />
      {(mode === 'damage' || mode === 'heal' || mode === 'temp') && (
        <AmountDialog character={character} max={max} mode={mode} title={label(mode)} send={send} onClose={close} onHit={setHit} />
      )}
      {hit !== null && <SaveDialog character={character} dc={concentrationDc(hit)} send={send} disabled={disabled} onClose={() => setHit(null)} />}
      {(mode === 'short' || mode === 'long') && <RestDialog character={character} mode={mode} title={label(mode)} send={send} fighting={fighting} onClose={close} />}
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
          className="h-20 w-full rounded-lg border border-edge bg-background text-center font-serif text-5xl font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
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
