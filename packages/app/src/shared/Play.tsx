// The controls of play on one character below the header: conditions, exhaustion, spell slots and hit dice.
import { Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { overrideKeys, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, IconBtn, Pips, SectionTitle, Stepper } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import { ClassNumbers, resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import { useEditing } from './editing-context.ts';
import { Explain } from './Explain.tsx';
import { pipClick } from './pips.ts';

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
    <div className="flex flex-col gap-6">
      <HitDice {...props} />
      <Conditions {...props} />
      <Exhaustion {...props} />
      <Slots {...props} />
      <ClassNumbers sheet={props.sheet} />
      <Resources {...props} />
      <StoredValues {...props} />
    </div>
  );
}

function Conditions({ character, send, disabled }: Props) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  // Exhaustion is a level of its own, not a condition to add.
  const free = idsOfKind('condition').filter((id) => !id.endsWith('/exhaustion') && !Object.hasOwn(character.conditions, id));
  const held = Object.keys(character.conditions);
  return (
    <div>
      <SectionTitle
        action={
          <Popover
            label={t('play.addCondition')}
            align="end"
            trigger={({ toggle }) => (
              <Btn size="sm" variant="outline" disabled={disabled || free.length === 0} onClick={toggle}>
                <Plus className="size-4" /> {t('common.add')}
              </Btn>
            )}
          >
            {(close) => (
              <div className="grid grid-cols-2 gap-1">
                {free.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="min-h-11 rounded-md border-0 bg-transparent px-2 text-left text-sm font-normal text-foreground hover:bg-secondary"
                    onClick={() => {
                      send('addCondition', { character: character.id, condition: id });
                      close();
                    }}
                  >
                    {nameOf(id, locale)}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        }
      >
        {t('play.conditions')}
      </SectionTitle>
      {held.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('party.none')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {held.map((id) => (
            <li key={id}>
              <Badge tone="pending" className="pr-1">
                {nameOf(id, locale)}
                <IconBtn label={t('play.removeCondition', { name: nameOf(id, locale) })} disabled={disabled} className="size-6" onClick={() => send('removeCondition', { character: character.id, condition: id })}>
                  <X className="size-3.5" />
                </IconBtn>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Exhaustion({ character, send, disabled }: Props) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('play.exhaustionTitle')}</h3>
      <Stepper label={t('play.exhaustionTitle')} value={character.exhaustion} max={MAX_EXHAUSTION} onChange={(level) => !disabled && send('setExhaustion', { character: character.id, level })} />
    </div>
  );
}

function SlotRow({ label, used, total, disabled, onSpend, onRestore, name }: {
  readonly label: string
  /** Names the total: it opens on what it is made of and can be corrected. */
  readonly name: ReactNode
  readonly used: number
  readonly total: number
  readonly disabled: boolean | undefined
  readonly onSpend: () => void
  readonly onRestore: () => void
}) {
  // One command for each slot, so each can be taken back by itself.
  const toggle = (index: number): void => {
    const change = pipClick(index, total, used);
    for (let n = 0; n < Math.abs(change); n++) (change > 0 ? onSpend : onRestore)();
  };
  return (
    <div className="flex items-center gap-3">
      <span className="w-28 text-muted-foreground">{name}</span>
      <Pips label={label} max={total} used={used} {...(!disabled && { onToggle: toggle })} />
    </div>
  );
}

const NAME = 'border-0 bg-transparent p-0 text-left font-normal text-muted-foreground underline decoration-dotted underline-offset-4';

function Slots({ character, sheet, send, disabled }: Props) {
  const { t } = useI18n();
  const force = disabled ? undefined : send;
  const pact = sheet.pactSlots;
  if (!pact && !sheet.spellSlots.some((n) => n > 0)) return null;
  const slot = (type: string, which: Record<string, unknown>): void => send(type, { character: character.id, ...which });
  return (
    <div>
      <SectionTitle>{t('sheet.slots')}</SectionTitle>
      <div className="flex flex-col">
        {sheet.spellSlots.map((total, i) => {
          if (total === 0) return null;
          const level = i + 1;
          return (
            <SlotRow
              key={level}
              label={t('sheet.slotLevel', { level: String(level) })}
              name={
                <Explain character={character} sheet={sheet} title={t('sheet.slotLevel', { level: String(level) })} overrideKey={overrideKeys.slots(level)} send={force} className={NAME}>
                  {t('sheet.slotLevel', { level: String(level) })}
                </Explain>
              }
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
            name={
              <Explain character={character} sheet={sheet} title={t('play.pactSlots', { level: String(pact.level) })} overrideKey="pactSlots" send={force} className={NAME}>
                {t('play.pactSlots', { level: String(pact.level) })}
              </Explain>
            }
            used={character.slots.pactUsed}
            total={pact.count}
            disabled={disabled}
            onSpend={() => slot('spendSlot', { pact: true })}
            onRestore={() => slot('restoreSlot', { pact: true })}
          />
        )}
      </div>
    </div>
  );
}

function HitDice({ character, sheet, send, disabled }: Props) {
  const { t } = useI18n();
  const force = disabled ? undefined : send;
  const [roll, setRoll] = useState('');
  const dice = Object.entries(sheet.hitPoints.hitDice);
  if (dice.length === 0) return null;
  return (
    <div>
      <SectionTitle>{t('play.hitDice')}</SectionTitle>
      <div className="flex flex-col gap-2">
        {dice.map(([die, total]) => {
          const sides = Number(die.slice(1));
          const used = character.hitDice.used[die] ?? 0;
          const number = typed(roll, 1, sides);
          const bad = roll.trim() !== '' && number === null;
          return (
            <div key={die} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
              <span className="text-base">
                <strong className="font-serif text-xl">{Math.max(0, total - used)}</strong>
                <span className="text-muted-foreground">{` / ${total} ${die}`}</span>
              </span>
              <span className="flex items-center gap-1">
                <Explain character={character} sheet={sheet} title={`${t('play.hitDice')} ${die}`} overrideKey={overrideKeys.hitDice(die)} send={force} className={NAME}>
                  {t('play.hitDiceTotal', { die })}
                </Explain>
                <CorrectValue character={character.id} name={t('play.hitDiceSpent', { die })} field={{ field: 'hitDiceUsed', die }} current={used} min={0} max={total} send={send} disabled={disabled} />
              </span>
              <span className="flex items-center gap-2">
                <input
                  className={cn('h-9 w-24 rounded-md border bg-background px-2 text-foreground', bad ? 'border-error' : 'border-border')}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={sides}
                  aria-label={t('play.ownRoll')}
                  placeholder={t('play.ownRollShort')}
                  title={t('play.ownRoll')}
                  value={roll}
                  onChange={(e) => setRoll(e.target.value)}
                />
                <Btn
                  size="sm"
                  variant="outline"
                  disabled={disabled || bad || used >= total}
                  onClick={() => {
                    send('spendHitDie', { character: character.id, die, ...(number !== null && { roll: number }) });
                    setRoll('');
                  }}
                >
                  {number === null ? t('play.rollHitDie') : t('play.spendHitDie')}
                </Btn>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Resources({ character, sheet, send, disabled }: Props) {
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
          const used = character.resources[r.id]?.used ?? 0;
          const name = resourceName(t, (id) => nameOf(id, locale), r);
          return (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
              <Explain character={character} sheet={sheet} title={name} overrideKey={overrideKeys.resource(r.id)} send={force} className={NAME}>
                {name}
              </Explain>
              <span className="flex items-center gap-1">
                <span className="font-serif text-xl font-semibold tabular-nums">{Math.max(0, r.max - used)}</span>
                <span className="text-muted-foreground">/ {r.max}</span>
                <CorrectValue character={character.id} name={t('play.usesSpent', { name })} field={{ field: 'resourceUsed', resource: r.id }} current={used} min={0} max={r.max} send={send} disabled={disabled} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Values kept on the character that no other control sets to every valid number. */
function StoredValues({ character, sheet, send, disabled }: Props) {
  const { t } = useI18n();
  const editing = useEditing();
  // Death saves are played while down, so they show then without Edit.
  const down = character.hp.damage >= sheet.hitPoints.max + character.hp.bonusMax;
  const rows = [
    { key: 'tempHp', name: t('play.tempHp'), field: { field: 'tempHp' }, current: character.hp.temp, max: 100_000, min: 0, counter: true },
    { key: 'bonusMax', name: t('play.bonusMax'), field: { field: 'bonusMax' }, current: character.hp.bonusMax, min: -10_000, max: 10_000, counter: false },
    { key: 'successes', name: t('play.deathSuccesses'), field: { field: 'deathSaves', which: 'successes' }, current: character.deathSaves.successes, min: 0, max: 3, counter: true },
    { key: 'failures', name: t('play.deathFailures'), field: { field: 'deathSaves', which: 'failures' }, current: character.deathSaves.failures, min: 0, max: 3, counter: true },
    { key: 'inspiration', name: t('play.inspiration'), field: { field: 'inspiration' }, current: character.inspiration, min: 0, max: 1, counter: true },
  ];
  const shown = rows.filter((r) => editing || (down && r.field.field === 'deathSaves') || (r.current !== 0 && r.key === 'inspiration'));
  if (shown.length === 0) return null;
  return (
    <div>
      <SectionTitle>{t('play.stored')}</SectionTitle>
      <div className="flex flex-col">
        {shown.map((r) => (
          <div key={r.key} className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{r.name}</span>
            <span className="flex items-center gap-1">
              <strong className="font-serif text-xl tabular-nums">{r.current}</strong>
              <CorrectValue always={down && r.field.field === 'deathSaves'} character={character.id} name={r.name} field={r.field} current={r.current} min={r.min} max={r.max} counter={r.counter} send={send} disabled={disabled} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Healing another player's character; `asks` when the DM decides it. */
export function HealOther({ character, send, asks, disabled }: {
  readonly character: string
  readonly send: Send
  readonly asks: boolean
  readonly disabled?: boolean
}) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const amount = typed(value, 1, MAX_AMOUNT);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input
        className="h-11 w-28 rounded-md border border-border bg-background px-3"
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={t('play.amount')}
        placeholder={t('play.amount')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Btn
        variant="outline"
        disabled={disabled || amount === null}
        onClick={() => {
          send('heal', { character, amount });
          setValue('');
        }}
      >
        {t(asks ? 'play.askHeal' : 'play.heal')}
      </Btn>
    </div>
  );
}
