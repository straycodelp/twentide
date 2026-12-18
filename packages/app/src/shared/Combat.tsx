// The initiative order and its turns, as the DM and the players see it.
import { useState, type CSSProperties } from 'react';
import type { Arms, CharacterId, CombatantId, Initiative, Reveal } from '@twentide/core';
import { ChevronDown, ChevronRight, ChevronUp, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, IconBtn, Panel, PanelHeader } from '../ui/kit.tsx';
import { Mark } from '../ui/mark.tsx';
import { ConfirmButton } from './ConfirmButton.tsx';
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
}

export interface Fight {
  readonly id: string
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
}

/** Whose turn it is, for a notice; null when it is nobody's the viewer plays. */
export function myTurn(fight: Fight): Fighter | null {
  return fight.fighters.find((f) => f.id === fight.turn && f.mine && f.character !== null) ?? null;
}

/** The row or banner of the turn in the colour of who plays it; the mark's for a monster. */
function turnColour(arms: Arms | undefined): CSSProperties {
  const colour = arms ? `var(--arms-${arms.colour})` : 'var(--mark)';
  return { borderColor: colour, backgroundColor: `color-mix(in srgb, ${colour} 22%, transparent)` };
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
    <span className="initiative flex flex-wrap items-center gap-2">
      <label className="m-0 flex flex-row items-center gap-2 text-sm text-muted-foreground">
        {t('fight.initiative')}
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

function DmTools({ fight, fighter, index, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly index: number, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const at = { combat: fight.id, combatant: fighter.id };
  const above = fight.fighters[index - 1];
  const twoBelow = fight.fighters[index + 2];
  const last = index === fight.fighters.length - 1;
  const hidden = fighter.reveal === 'hidden';
  return (
    <span className="flex items-center gap-1">
      <IconBtn label={t('fight.up')} disabled={disabled || !above} onClick={() => above && send('moveCombatant', { ...at, before: above.id })}>
        <ChevronUp className="size-5" />
      </IconBtn>
      <IconBtn label={t('fight.down')} disabled={disabled || last} onClick={() => send('moveCombatant', { ...at, before: twoBelow?.id ?? null })}>
        <ChevronDown className="size-5" />
      </IconBtn>
      {fighter.reveal !== undefined && (
        <IconBtn label={t('fight.hiddenHint')} aria-pressed={hidden} disabled={disabled} onClick={() => send('revealMonster', { ...at, reveal: hidden ? 'name' : 'hidden' })}>
          {hidden ? <EyeOff className="size-5 text-pending" /> : <Eye className="size-5" />}
        </IconBtn>
      )}
      <ConfirmButton label={t('fight.remove')} confirm={t('fight.removeConfirm')} disabled={disabled} onConfirm={() => send('removeCombatant', at)} />
    </span>
  );
}

export function CombatPanel({ fight, isDm, send, disabled }: Props) {
  const { t } = useI18n();
  const current = fight.fighters.find((f) => f.id === fight.turn);
  const mine = isDm ? null : myTurn(fight);
  const rolling = fight.turn === null;
  return (
    <div className="fight flex flex-col gap-4">
      <div className="fight-head flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 font-serif text-3xl leading-tight font-semibold">{rolling ? t('fight.rolling') : t('fight.round', { n: fight.round })}</h2>
          {!rolling && <p className="m-0 mt-1 text-muted-foreground">{t('fight.turnOf', { name: current?.name ?? t('fight.someone') })}</p>}
        </div>
        {isDm && (
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmButton variant="outline" label={t('fight.end')} confirm={t('fight.endConfirm')} disabled={disabled} onConfirm={() => send('endCombat', { combat: fight.id })} />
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
        <ol className="m-0 list-none p-0">
          {fight.fighters.map((f, i) => {
            const active = f.id === fight.turn;
            return (
              <li
                key={f.id}
                className={cn('fighter flex flex-wrap items-center gap-3 border-b border-l-8 border-b-border px-3 py-2 last:border-b-0', active ? 'active' : 'border-l-transparent', f.reveal === 'hidden' && !active && 'bg-sunken')}
                style={active ? turnColour(f.arms) : undefined}
                aria-current={active ? 'step' : undefined}
              >
                <span className="flex min-w-40 flex-1 flex-wrap items-center gap-2 font-medium">
                  {f.arms && <Mark arms={f.arms} />}
                  {f.name}
                  {f.reveal === 'hidden' && <Badge tone="pending">{t('fight.hidden')}</Badge>}
                </span>
                {isDm || f.mine ? (
                  <InitiativeInput key={`${f.id}:${f.initiative ?? ''}`} fight={fight} fighter={f} send={send} disabled={disabled} />
                ) : (
                  <span className="w-12 text-center font-serif text-2xl font-semibold tabular-nums">{f.initiative ?? '—'}</span>
                )}
                {isDm && <DmTools fight={fight} fighter={f} index={i} send={send} disabled={disabled} />}
              </li>
            );
          })}
        </ol>
      </Panel>
    </div>
  );
}
