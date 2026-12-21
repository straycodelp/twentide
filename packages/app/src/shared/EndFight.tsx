// Ending a fight, and which concentrations end with it.
import { useState } from 'react';
import { MAX_EXPERIENCE } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import type { Fight, Fighter } from './Combat.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

/** A spell of this many rounds or fewer is over by the time a fight is. */
const FIGHT_LENGTH = 10;

type Concentrating = Fighter & { readonly character: string, readonly concentration: string };
const concentrating = (f: Fighter): f is Concentrating => f.character !== null && f.concentration !== undefined;

/** The points the monsters of the packs give and the characters that share them. */
function shareOf(fight: Fight): { readonly sum: number, readonly characters: readonly string[] } {
  const characters = [...new Set(fight.fighters.flatMap((f) => (f.character === null ? [] : [f.character])))];
  return { sum: fight.fighters.reduce((total, f) => total + (f.character === null ? (f.xp ?? 0) : 0), 0), characters };
}

export function EndFight({ fight, send, disabled, experience = false }: { readonly fight: Fight, readonly send: Send, readonly disabled: boolean | undefined, readonly experience?: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf, duration } = useContent();
  const held = fight.fighters.filter(concentrating);
  const [closing, setClosing] = useState<ReadonlySet<string>>(new Set());
  const { sum, characters } = shareOf(fight);
  const proposed = experience && sum > 0 && characters.length > 0;
  // The proposal is the sum shared out; the DM may change what each gets, or leave it.
  const [each, setEach] = useState('');
  const [giving, setGiving] = useState(false);
  const amount = Number(each);
  const validEach = each.trim() !== '' && Number.isInteger(amount) && amount >= 1 && amount <= MAX_EXPERIENCE;
  const isShort = (spell: string): boolean => (duration(spell)?.rounds ?? Infinity) <= FIGHT_LENGTH;
  const toggle = (id: string, on: boolean): void => setClosing((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  const end = (): void => {
    const concentrations = held.map((f) => f.character).filter((id) => closing.has(id));
    if (proposed && giving && validEach) send('gainExperience', { targets: characters.map((character) => ({ target: { character }, amount })) });
    send('endCombat', { combat: fight.id, ...(concentrations.length > 0 && { concentrations }) });
  };
  return (
    <ConfirmButton
      variant="outline"
      size="md"
      className="min-h-14 px-6 text-lg"
      label={t('fight.end')}
      question={t('fight.endConfirm')}
      disabled={disabled}
      onAsk={() => {
        setClosing(new Set(held.filter((f) => isShort(f.concentration)).map((f) => f.character)));
        setEach(String(Math.floor(sum / Math.max(1, characters.length))));
        setGiving(proposed);
      }}
      onConfirm={end}
      details={
        (held.length > 0 || proposed) && (
          <div className="flex flex-col gap-3">
            {proposed && (
              <label className="m-0 flex min-h-11 flex-row flex-wrap items-center gap-3 text-base">
                <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={giving} onChange={(e) => setGiving(e.target.checked)} />
                {t('xp.fightGive', { sum, count: characters.length })}
                <input type="number" inputMode="numeric" min={1} max={MAX_EXPERIENCE} className="h-11 w-28 rounded-md border border-border bg-background px-3 text-foreground" aria-label={t('xp.fightEach')} value={each} onChange={(e) => setEach(e.target.value)} />
              </label>
            )}
            {held.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
            <legend className="mb-1 p-0 text-sm text-muted-foreground">{t('fight.endConcentrations')}</legend>
            {held.map((f) => (
              <label key={f.character} className="m-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base">
                <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={closing.has(f.character)} onChange={(e) => toggle(f.character, e.target.checked)} />
                {t('fight.concentrationOf', { name: f.name, spell: nameOf(f.concentration, locale) })}
              </label>
            ))}
          </fieldset>
            )}
          </div>
        )
      }
    />
  );
}
