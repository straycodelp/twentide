// The initiative order and its turns, as the DM and the players see it.
import { useState } from 'react';
import type { CharacterId, CombatantId, Initiative, Reveal } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from './ConfirmButton.tsx';
import type { Send } from './Play.tsx';

const MAX_INITIATIVE = 99;

export interface Fighter {
  readonly id: CombatantId
  readonly name: string
  readonly initiative: Initiative
  /** Null for a monster. */
  readonly character: CharacterId | null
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

function InitiativeInput({ fight, fighter, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const [value, setValue] = useState(fighter.initiative === null ? '' : String(fighter.initiative));
  const [bonus, setBonus] = useState('0');
  const typed = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(typed) && Math.abs(typed) <= MAX_INITIATIVE;
  const at = { combat: fight.id, combatant: fighter.id };
  const monsterBonus = Number(bonus);
  return (
    <span className="row initiative">
      <input
        type="number"
        min={-MAX_INITIATIVE}
        max={MAX_INITIATIVE}
        value={value}
        aria-label={t('fight.initiative')}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => valid && typed !== fighter.initiative && send('setInitiative', { ...at, value: typed })}
        onKeyDown={(e) => e.key === 'Enter' && valid && send('setInitiative', { ...at, value: typed })}
      />
      {fighter.character === null && (
        <label className="check-label small muted">
          {t('fight.bonus')}
          <input type="number" min={-50} max={50} value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </label>
      )}
      <button
        type="button"
        className="secondary"
        disabled={disabled}
        onClick={() => send('setInitiative', { ...at, roll: fighter.character === null && Number.isInteger(monsterBonus) ? { bonus: monsterBonus } : {} })}
      >
        {t('fight.roll')}
      </button>
    </span>
  );
}

function DmTools({ fight, fighter, index, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly index: number, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const at = { combat: fight.id, combatant: fighter.id };
  const above = fight.fighters[index - 1];
  const twoBelow = fight.fighters[index + 2];
  const last = index === fight.fighters.length - 1;
  return (
    <span className="row item-actions">
      <button type="button" className="secondary" aria-label={t('fight.up')} title={t('fight.up')} disabled={disabled || !above} onClick={() => above && send('moveCombatant', { ...at, before: above.id })}>
        ↑
      </button>
      <button type="button" className="secondary" aria-label={t('fight.down')} title={t('fight.down')} disabled={disabled || last} onClick={() => send('moveCombatant', { ...at, before: twoBelow?.id ?? null })}>
        ↓
      </button>
      {fighter.reveal !== undefined && (
        <label className="check-label">
          <input type="checkbox" checked={fighter.reveal === 'hidden'} disabled={disabled} onChange={(e) => send('revealMonster', { ...at, reveal: e.target.checked ? 'hidden' : 'name' })} />
          {t('fight.hidden')}
        </label>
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
    <div className="card fight">
      <div className="row fight-head">
        <h2>{rolling ? t('fight.rolling') : t('fight.round', { n: fight.round })}</h2>
        {!rolling && <span className="muted">{t('fight.turnOf', { name: current?.name ?? t('fight.someone') })}</span>}
      </div>
      {mine && (
        <div className="banner your-turn">
          <strong>{t('fight.yourTurn', { name: mine.name })}</strong>
          <button type="button" disabled={disabled} onClick={() => send('endMyTurn', { combat: fight.id, from: mine.id })}>
            {t('fight.endMyTurn')}
          </button>
        </div>
      )}
      {fight.fighters.length === 0 && <p className="muted">{t('fight.empty')}</p>}
      <ol className="list order">
        {fight.fighters.map((f, i) => (
          <li key={f.id} className={f.id === fight.turn ? 'fighter active' : 'fighter'} aria-current={f.id === fight.turn ? 'step' : undefined}>
            <span className="fighter-name">
              <strong>{f.name}</strong>
              {f.reveal === 'hidden' && <span className="badge pending">{t('fight.hidden')}</span>}
            </span>
            {isDm || f.mine ? (
              <InitiativeInput key={`${f.id}:${f.initiative ?? ''}`} fight={fight} fighter={f} send={send} disabled={disabled} />
            ) : (
              <span className="initiative-value">{f.initiative ?? '—'}</span>
            )}
            {isDm && <DmTools fight={fight} fighter={f} index={i} send={send} disabled={disabled} />}
          </li>
        ))}
      </ol>
      {isDm && (
        <div className="row">
          <button type="button" disabled={disabled || fight.fighters.length === 0} onClick={() => send('nextTurn', { combat: fight.id, from: fight.turn })}>
            {rolling ? t('fight.begin') : t('fight.next')}
          </button>
          <ConfirmButton label={t('fight.end')} confirm={t('fight.endConfirm')} disabled={disabled} onConfirm={() => send('endCombat', { combat: fight.id })} />
        </div>
      )}
    </div>
  );
}
