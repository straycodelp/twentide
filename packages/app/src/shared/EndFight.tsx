// Ending a fight, and which concentrations end with it.
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import type { Fight, Fighter } from './Combat.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

/** A spell of this many rounds or fewer is over by the time a fight is. */
const FIGHT_LENGTH = 10;

type Concentrating = Fighter & { readonly character: string, readonly concentration: string };
const concentrating = (f: Fighter): f is Concentrating => f.character !== null && f.concentration !== undefined;

export function EndFight({ fight, send, disabled }: { readonly fight: Fight, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf, duration } = useContent();
  const held = fight.fighters.filter(concentrating);
  const [closing, setClosing] = useState<ReadonlySet<string>>(new Set());
  const isShort = (spell: string): boolean => (duration(spell)?.rounds ?? Infinity) <= FIGHT_LENGTH;
  const toggle = (id: string, on: boolean): void => setClosing((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  const end = (): void => {
    const concentrations = held.map((f) => f.character).filter((id) => closing.has(id));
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
      onAsk={() => setClosing(new Set(held.filter((f) => isShort(f.concentration)).map((f) => f.character)))}
      onConfirm={end}
      details={
        held.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
            <legend className="mb-1 p-0 text-sm text-muted-foreground">{t('fight.endConcentrations')}</legend>
            {held.map((f) => (
              <label key={f.character} className="m-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base">
                <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={closing.has(f.character)} onChange={(e) => toggle(f.character, e.target.checked)} />
                {t('fight.concentrationOf', { name: f.name, spell: nameOf(f.concentration, locale) })}
              </label>
            ))}
          </fieldset>
        )
      }
    />
  );
}
