// The controls of play on one character: hit points, conditions, spell slots, hit dice and rests.
import { useState } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

export type Send = (type: string, args: Record<string, unknown>) => void;

const MAX_AMOUNT = 100_000;
const MAX_EXHAUSTION = 6;

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled?: boolean
}

/** The whole number typed, from `min` to `max`, or null. */
function typed(value: string, min: number, max: number): number | null {
  const n = Number(value);
  return value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function PlayControls(props: Props) {
  return (
    <div className="play">
      <HitPoints {...props} />
      <Conditions {...props} />
      <Slots {...props} />
      <HitDice {...props} />
      <Rests {...props} />
    </div>
  );
}

function HitPoints({ character, send, disabled }: Props) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const amount = typed(value, 1, MAX_AMOUNT);
  const act = (type: string): void => {
    send(type, { character: character.id, amount });
    setValue('');
  };
  const off = disabled || amount === null;
  return (
    <div className="row">
      <input
        className="amount"
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={t('play.amount')}
        placeholder={t('play.amount')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button disabled={off} onClick={() => act('applyDamage')}>{t('play.damage')}</button>
      <button className="heal" disabled={off} onClick={() => act('heal')}>{t('play.heal')}</button>
      <button className="secondary" disabled={off} onClick={() => act('setTempHp')}>{t('play.tempHp')}</button>
    </div>
  );
}

function Conditions({ character, send, disabled }: Props) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  // Exhaustion is a level of its own, not a condition to add.
  const free = idsOfKind('condition').filter((id) => !id.endsWith('/exhaustion') && !Object.hasOwn(character.conditions, id));
  const [picked, setPicked] = useState('');
  const condition = free.includes(picked) ? picked : (free[0] ?? '');
  const setLevel = (level: number): void => send('setExhaustion', { character: character.id, level });
  return (
    <>
      <h4>{t('play.conditions')}</h4>
      <div className="row">
        {Object.keys(character.conditions).map((id) => (
          <button key={id} className="secondary chip" disabled={disabled} aria-label={t('play.removeCondition', { name: nameOf(id, locale) })} onClick={() => send('removeCondition', { character: character.id, condition: id })}>
            {nameOf(id, locale)} ×
          </button>
        ))}
        <select aria-label={t('play.conditions')} value={condition} onChange={(e) => setPicked(e.target.value)}>
          {free.map((id) => (
            <option key={id} value={id}>
              {nameOf(id, locale)}
            </option>
          ))}
        </select>
        <button className="secondary" disabled={disabled || !condition} onClick={() => send('addCondition', { character: character.id, condition })}>
          {t('common.add')}
        </button>
      </div>
      <div className="row">
        <span>{t('play.exhaustion', { level: String(character.exhaustion) })}</span>
        <button className="secondary" aria-label={t('play.exhaustionLess')} disabled={disabled || character.exhaustion <= 0} onClick={() => setLevel(character.exhaustion - 1)}>
          −
        </button>
        <button className="secondary" aria-label={t('play.exhaustionMore')} disabled={disabled || character.exhaustion >= MAX_EXHAUSTION} onClick={() => setLevel(character.exhaustion + 1)}>
          +
        </button>
      </div>
    </>
  );
}

function SlotRow({ label, used, total, disabled, onSpend, onRestore }: {
  readonly label: string
  readonly used: number
  readonly total: number
  readonly disabled: boolean | undefined
  readonly onSpend: () => void
  readonly onRestore: () => void
}) {
  const { t } = useI18n();
  return (
    <div className="row">
      <span className="slot-label">{label}</span>
      <strong>{`${Math.max(0, total - used)} / ${total}`}</strong>
      <button disabled={disabled || used >= total} onClick={onSpend}>{t('play.use')}</button>
      <button className="secondary" disabled={disabled || used <= 0} onClick={onRestore}>{t('play.restore')}</button>
    </div>
  );
}

function Slots({ character, sheet, send, disabled }: Props) {
  const { t } = useI18n();
  const pact = sheet.pactSlots;
  if (!pact && !sheet.spellSlots.some((n) => n > 0)) return null;
  const slot = (type: string, which: Record<string, unknown>): void => send(type, { character: character.id, ...which });
  return (
    <>
      <h4>{t('sheet.slots')}</h4>
      {sheet.spellSlots.map((total, i) => {
        if (total === 0) return null;
        const level = i + 1;
        return (
          <SlotRow
            key={level}
            label={t('sheet.slotLevel', { level: String(level) })}
            used={character.slots.used[String(level)] ?? 0}
            total={total}
            disabled={disabled}
            onSpend={() => slot('spendSlot', { level })}
            onRestore={() => slot('restoreSlot', { level })}
          />
        );
      })}
      {pact && (
        <SlotRow
          label={t('play.pactSlots', { level: String(pact.level) })}
          used={character.slots.pactUsed}
          total={pact.count}
          disabled={disabled}
          onSpend={() => slot('spendSlot', { pact: true })}
          onRestore={() => slot('restoreSlot', { pact: true })}
        />
      )}
    </>
  );
}

function HitDice({ character, sheet, send, disabled }: Props) {
  const { t } = useI18n();
  const [roll, setRoll] = useState('');
  const dice = Object.entries(sheet.hitPoints.hitDice);
  if (dice.length === 0) return null;
  return (
    <>
      <h4>{t('play.hitDice')}</h4>
      {dice.map(([die, total]) => {
        const sides = Number(die.slice(1));
        const used = character.hitDice.used[die] ?? 0;
        const number = typed(roll, 1, sides);
        const bad = roll.trim() !== '' && number === null;
        return (
          <div className="row" key={die}>
            <span className="slot-label">{die}</span>
            <strong>{`${Math.max(0, total - used)} / ${total}`}</strong>
            <button
              disabled={disabled || bad || used >= total}
              onClick={() => {
                send('spendHitDie', { character: character.id, die, ...(number !== null && { roll: number }) });
                setRoll('');
              }}
            >
              {number === null ? t('play.rollHitDie') : t('play.spendHitDie')}
            </button>
          </div>
        );
      })}
      <label>
        {t('play.ownRoll')}
        <input className="amount" type="number" inputMode="numeric" min={1} value={roll} onChange={(e) => setRoll(e.target.value)} />
      </label>
    </>
  );
}

/** A long rest asks twice: it gives back everything. */
function Rests({ character, send, disabled }: Props) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="row">
      <button className="secondary" disabled={disabled} onClick={() => send('shortRest', { character: character.id })}>
        {t('play.shortRest')}
      </button>
      <button
        className={confirming ? '' : 'secondary'}
        disabled={disabled}
        onBlur={() => setConfirming(false)}
        onClick={() => {
          if (!confirming) return setConfirming(true);
          setConfirming(false);
          send('longRest', { character: character.id });
        }}
      >
        {confirming ? t('play.confirmLongRest') : t('play.longRest')}
      </button>
    </div>
  );
}

/** Healing asked for another player's character: the DM decides. */
export function HealOther({ character, send, disabled }: { readonly character: string, readonly send: Send, readonly disabled?: boolean }) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const amount = typed(value, 1, MAX_AMOUNT);
  return (
    <div className="row">
      <input
        className="amount"
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={t('play.amount')}
        placeholder={t('play.amount')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        className="secondary"
        disabled={disabled || amount === null}
        onClick={() => {
          send('heal', { character, amount });
          setValue('');
        }}
      >
        {t('play.askHeal')}
      </button>
    </div>
  );
}
