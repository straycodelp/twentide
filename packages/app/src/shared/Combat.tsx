// The initiative order and its turns, as the DM and the players see it.
import { useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { bandOf, type Arms, type Band, type CharacterId, type CombatantId, type Initiative, type Reveal } from '@twentide/core';
import { ChevronRight, Eye, EyeOff, GripVertical, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, IconBtn, Panel, PanelHeader } from '../ui/kit.tsx';
import { Mark } from '../ui/mark.tsx';
import { useReorder, type Step } from '../ui/useReorder.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import type { Send } from './Play.tsx';

const MAX_INITIATIVE = 99;

export interface Fighter {
  readonly id: CombatantId
  readonly name: string
  readonly initiative: Initiative
  /** Null for a monster. */
  readonly character: CharacterId | null
  readonly arms?: Arms | undefined
  /** The DM's only: what players see of a monster. */
  readonly reveal?: Reveal | undefined
  /** The viewer may set its initiative and end its turn. */
  readonly mine: boolean
  /** A monster's, as far as the viewer may see: the band from `band` up, down and conditions from `name` up. */
  readonly band?: Band | undefined
  readonly down?: boolean | undefined
  readonly conditions?: readonly string[] | undefined
  /** The DM's only: armor class and hit points left of the maximum, null where not known. */
  readonly ac?: number | null | undefined
  readonly hp?: { readonly left: number, readonly max: number } | null | undefined
}

export interface Fight {
  readonly id: string
  /** The DM's only: the encounter it comes from. */
  readonly name?: string | undefined
  readonly round: number
  /** `hidden` when a player cannot see whose turn it is. */
  readonly turn: CombatantId | 'hidden' | null
  /** In the order. */
  readonly fighters: readonly Fighter[]
}

interface Props {
  readonly fight: Fight
  readonly isDm: boolean
  readonly send: Send
  readonly disabled?: boolean | undefined
  /** The DM's: moves a combatant before another, or to the end. */
  readonly onMove?: ((combatant: CombatantId, before: CombatantId | null) => Promise<unknown>) | undefined
  /** The DM's: the combatants picked as targets, and how a row is picked. */
  readonly picked?: ReadonlySet<CombatantId> | undefined
  readonly onPick?: ((combatant: CombatantId, on: boolean) => void) | undefined
  /** The DM's: more tools at the end of a row. */
  readonly rowTools?: ((fighter: Fighter) => ReactNode) | undefined
}

/** Whose turn it is, for a notice; null when it is nobody's the viewer plays. */
export function myTurn(fight: Fight): Fighter | null {
  return fight.fighters.find((f) => f.id === fight.turn && f.mine && f.character !== null) ?? null;
}

/** The row or banner of the turn in the colour of who plays it; the mark's for a monster. */
function turnColour(arms: Arms | undefined, under = 'transparent'): CSSProperties {
  const colour = arms ? `var(--arms-${arms.colour})` : 'var(--mark)';
  return { borderColor: colour, backgroundColor: `color-mix(in srgb, ${colour} 22%, ${under})` };
}

const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground tabular-nums';

function InitiativeInput({ fight, fighter, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const [value, setValue] = useState(fighter.initiative === null ? '' : String(fighter.initiative));
  const [bonus, setBonus] = useState('0');
  const typed = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(typed) && Math.abs(typed) <= MAX_INITIATIVE;
  const at = { combat: fight.id, combatant: fighter.id };
  const monsterBonus = Number(bonus);
  return (
    <span className="initiative order-3 flex w-full flex-nowrap items-center justify-end gap-2 @2xl:order-none @2xl:w-72">
      <label className="m-0 flex flex-row items-center gap-2 text-sm text-muted-foreground">
        {/* The panel is headed "Initiative": on every row the word is only for a screen reader. */}
        <span className="sr-only">{t('fight.initiative')}</span>
        <input
          type="number"
          className={cn(FIELD, 'w-20 text-center font-serif text-xl font-semibold')}
          min={-MAX_INITIATIVE}
          max={MAX_INITIATIVE}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => valid && typed !== fighter.initiative && send('setInitiative', { ...at, value: typed })}
          onKeyDown={(e) => e.key === 'Enter' && valid && send('setInitiative', { ...at, value: typed })}
        />
      </label>
      {fighter.character === null && (
        <label className="m-0 flex flex-row items-center gap-2 text-sm text-muted-foreground">
          {t('fight.bonus')}
          <input type="number" className={cn(FIELD, 'w-16')} min={-50} max={50} value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </label>
      )}
      <Btn
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => send('setInitiative', { ...at, roll: fighter.character === null && Number.isInteger(monsterBonus) ? { bonus: monsterBonus } : {} })}
      >
        {t('fight.roll')}
      </Btn>
    </span>
  );
}

const BAND_TONE = { unhurt: 'success', hurt: 'neutral', bloodied: 'pending', down: 'error' } as const;

/** What the viewer sees of a combatant's state: the DM's numbers, a player's band, down, and the conditions. */
function Vitals({ fighter }: { readonly fighter: Fighter }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { ac, hp, band, down, conditions } = fighter;
  const shown = band ?? (down === true ? 'down' : undefined);
  return (
    <span className="vitals flex flex-wrap items-center gap-1.5 text-sm">
      {ac !== undefined && ac !== null && <Badge>{t('fight.acShort', { n: ac })}</Badge>}
      {hp && <Badge tone={BAND_TONE[bandOf(hp.left, hp.max)]}>{t('fight.hpShort', { left: hp.left, max: hp.max })}</Badge>}
      {!hp && shown && <Badge tone={BAND_TONE[shown]}>{t(`fight.band.${shown}`)}</Badge>}
      {(conditions ?? []).map((id) => (
        <Badge key={id} tone="accent">
          {nameOf(id, locale)}
        </Badge>
      ))}
    </span>
  );
}

function DmTools({ fight, fighter, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const at = { combat: fight.id, combatant: fighter.id };
  const hidden = fighter.reveal === 'hidden';
  return (
    <span className="flex items-center gap-1 @2xl:w-24 @2xl:justify-end">
      {fighter.reveal !== undefined && (
        <IconBtn label={t('fight.hiddenHint')} aria-pressed={hidden} disabled={disabled} onClick={() => send('revealMonster', { ...at, reveal: hidden ? 'name' : 'hidden' })}>
          {hidden ? <EyeOff className="size-5 text-pending" /> : <Eye className="size-5" />}
        </IconBtn>
      )}
      <IconBtn label={t('fight.remove')} disabled={disabled} onClick={() => send('removeCombatant', at)}>
        <Trash2 className="size-5" aria-hidden />
      </IconBtn>
    </span>
  );
}

const STEPS: Readonly<Record<Step, `fight.${Step}`>> = { picked: 'fight.picked', moved: 'fight.moved', dropped: 'fight.dropped', cancelled: 'fight.cancelled' };

/** The order; the DM drags a row, or picks it up from the keyboard, to settle it. */
function Order({ fight, isDm, send, disabled, onMove, picked, onPick, rowTools }: Props) {
  const { t } = useI18n();
  const [said, setSaid] = useState('');
  const byId = new Map(fight.fighters.map((f) => [f.id, f]));
  const sortable = isDm && onMove !== undefined;
  const { list, order, held, handleProps } = useReorder<CombatantId>({
    ids: fight.fighters.map((f) => f.id),
    onMove: (id, before) => onMove?.(id, before) ?? Promise.resolve(),
    announce: (step, id, position) => setSaid(t(STEPS[step], { name: byId.get(id)?.name ?? '', n: position + 1, total: fight.fighters.length })),
  });
  return (
    <>
      <ol ref={list} className="reorder @container relative m-0 list-none p-0">
        {order.map((id) => {
          const f = byId.get(id);
          if (!f) return null;
          const active = f.id === fight.turn;
          return (
            <li
              key={f.id}
              data-held={held === f.id || undefined}
              className={cn('fighter flex flex-wrap items-center gap-3 border-b border-l-8 border-b-border bg-card px-3 py-2 last:border-b-0', active ? 'active' : 'border-l-transparent', f.reveal === 'hidden' && !active && 'bg-sunken')}
              style={active ? turnColour(f.arms, 'var(--card)') : undefined}
              aria-current={active ? 'step' : undefined}
            >
              {sortable && <Grip name={f.name} held={held === f.id} disabled={disabled || order.length < 2} {...handleProps(f.id)} />}
              {onPick && (
                <input
                  type="checkbox"
                  className="size-5 min-h-0 shrink-0 accent-primary"
                  aria-label={t('fight.pick', { name: f.name })}
                  checked={picked?.has(f.id) ?? false}
                  onChange={(e) => onPick(f.id, e.target.checked)}
                />
              )}
              <span className="flex min-w-40 flex-1 flex-wrap items-center gap-2 font-medium">
                {f.arms && <Mark arms={f.arms} />}
                {f.name}
                {f.reveal === 'hidden' && <Badge tone="pending">{t('fight.hidden')}</Badge>}
                <Vitals fighter={f} />
              </span>
              {isDm || f.mine ? (
                <InitiativeInput key={`${f.id}:${f.initiative ?? ''}`} fight={fight} fighter={f} send={send} disabled={disabled} />
              ) : (
                <span className="order-3 w-full text-right font-serif text-2xl font-semibold tabular-nums @2xl:order-none @2xl:w-72">{f.initiative ?? '—'}</span>
              )}
              {isDm && rowTools?.(f)}
              {isDm && <DmTools fight={fight} fighter={f} send={send} disabled={disabled} />}
            </li>
          );
        })}
      </ol>
      {sortable && (
        <>
          <p id="reorder-help" className="sr-only">{t('fight.reorderHelp')}</p>
          <p className="sr-only" aria-live="polite">{said}</p>
        </>
      )}
    </>
  );
}

function Grip({ name, held, ...props }: { readonly name: string, readonly held: boolean } & ComponentProps<'button'>) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t('fight.reorder', { name })}
      aria-describedby="reorder-help"
      aria-pressed={held}
      className="grip inline-flex size-11 min-h-0 shrink-0 touch-none cursor-grab items-center justify-center rounded-md border border-transparent bg-transparent p-0 text-muted-foreground select-none hover:bg-secondary active:cursor-grabbing disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-secondary aria-pressed:text-foreground"
      {...props}
    >
      <GripVertical className="size-5" aria-hidden />
    </button>
  );
}

export function CombatPanel({ fight, isDm, send, disabled, onMove, picked, onPick, rowTools }: Props) {
  const { t } = useI18n();
  const current = fight.fighters.find((f) => f.id === fight.turn);
  const mine = isDm ? null : myTurn(fight);
  const rolling = fight.turn === null;
  return (
    <div className="fight flex flex-col gap-4">
      {fight.name && <p className="fight-name m-0 font-serif text-xl font-semibold break-words text-muted-foreground">{fight.name}</p>}
      <div className="fight-head flex flex-wrap items-center justify-between gap-3">
        {rolling ? (
          <h2 className="m-0 font-serif text-3xl leading-tight font-semibold">{t('fight.rolling')}</h2>
        ) : (
          <div className="flex items-center gap-4">
            <h2 className="m-0 flex min-h-14 min-w-20 flex-col items-center justify-center rounded-md border border-border bg-card px-4 py-1">
              <span className="font-sans text-xs font-normal text-muted-foreground">{t('fight.roundLabel')}</span>{' '}
              <span className="font-serif text-2xl leading-tight font-semibold tabular-nums">{fight.round}</span>
            </h2>
            <p className="m-0 text-muted-foreground">{t('fight.turnOf', { name: current?.name ?? t('fight.someone') })}</p>
          </div>
        )}
        {isDm && (
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmButton variant="outline" size="md" className="min-h-14 px-6 text-lg" label={t('fight.end')} question={t('fight.endConfirm')} disabled={disabled} onConfirm={() => send('endCombat', { combat: fight.id })} />
            <Btn variant="primary" className="min-h-14 px-6 text-lg" disabled={disabled || fight.fighters.length === 0} onClick={() => send('nextTurn', { combat: fight.id, from: fight.turn })}>
              {rolling ? t('fight.begin') : t('fight.next')} <ChevronRight className="size-5" aria-hidden />
            </Btn>
          </div>
        )}
      </div>
      {mine && (
        <div className="your-turn flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 p-4" style={turnColour(mine.arms)}>
          <strong className="font-serif text-lg">{t('fight.yourTurn', { name: mine.name })}</strong>
          <Btn variant="primary" disabled={disabled} onClick={() => send('endMyTurn', { combat: fight.id, from: mine.id })}>
            {t('fight.endMyTurn')}
          </Btn>
        </div>
      )}
      <Panel>
        <PanelHeader title={t('fight.initiative')} />
        {fight.fighters.length === 0 && <p className="m-0 p-4 text-muted-foreground">{t('fight.empty')}</p>}
        <Order fight={fight} isDm={isDm} send={send} disabled={disabled} onMove={onMove} picked={picked} onPick={onPick} rowTools={rowTools} />
      </Panel>
    </div>
  );
}
