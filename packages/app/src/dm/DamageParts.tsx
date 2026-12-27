// What is dealt: the attack of the monster whose turn it is, then an amount for each type.
import { useId } from 'react';
import { Plus } from 'lucide-react';
import { DAMAGE_TYPES, type DamageType } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { FIELD, NUMBER_FIELD } from '../ui/field.ts';
import { Btn } from '../ui/kit.tsx';
import type { Strike } from './damage-facts.ts';
import { MAX_AMOUNT, type TypedPart } from './damage-amounts.ts';

export function StrikePick({ of, strikes, used, onUse }: {
  readonly of: string
  readonly strikes: readonly Strike[]
  readonly used: string | null
  /** Null when the one in use is pressed again. */
  readonly onUse: (strike: Strike | null) => void
}) {
  const { t } = useI18n();
  const detail = strikes.find((s) => s.key === used)?.detail;
  const label = t('fight.attackOf', { name: of });
  return (
    <div className="flex flex-col gap-1" role="group" aria-label={label}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-2">
        {strikes.map((s) => (
          <Btn key={s.key} size="sm" variant={s.key === used ? 'primary' : 'outline'} className="min-h-11 max-w-full shrink" aria-pressed={s.key === used} onClick={() => onUse(s.key === used ? null : s)}>
            {s.name}
          </Btn>
        ))}
      </div>
      {detail !== undefined && <span className="text-sm text-muted-foreground">{detail}</span>}
    </div>
  );
}

export function DamageParts({ parts, onChange, autoFocus }: { readonly parts: readonly TypedPart[], readonly onChange: (parts: readonly TypedPart[]) => void, readonly autoFocus: boolean }) {
  const { t } = useI18n();
  const first = useId();
  const change = (at: number, to: Partial<TypedPart>): void => onChange(parts.map((p, i) => (i === at ? { ...p, ...to } : p)));
  const free = (at: number): readonly DamageType[] => DAMAGE_TYPES.filter((type) => !parts.some((p, i) => i !== at && p.type === type));
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={first} className="m-0 text-sm text-muted-foreground">
        {t('fight.sameAmount')}
      </label>
      <div className="flex flex-col gap-2">
        {parts.map((part, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              ref={(field) => void (autoFocus && i === 0 && field?.setAttribute('autofocus', ''))}
              id={i === 0 ? first : undefined}
              aria-label={i === 0 ? undefined : t('fight.amountMore', { n: i + 1 })}
              className={`${NUMBER_FIELD} w-20`}
              type="number"
              min={0}
              max={MAX_AMOUNT}
              value={part.amount}
              onChange={(e) => change(i, { amount: e.target.value })}
            />
            <select className={`${FIELD} flex-1`} aria-label={parts.length > 1 ? `${t('fight.damageType')} ${i + 1}` : t('fight.damageType')} value={part.type ?? ''} onChange={(e) => change(i, { type: DAMAGE_TYPES.find((d) => d === e.target.value) ?? null })}>
              <option value="">{t('fight.noType')}</option>
              {free(i).map((type) => (
                <option key={type} value={type}>
                  {t(`damage.${type}`)}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {/* Beside an amount of no type, a second one would only be a sum to do. */}
      {parts.every((p) => p.type !== null) && parts.length < DAMAGE_TYPES.length && (
        <Btn size="sm" variant="outline" className="mt-1 min-h-11 self-start" onClick={() => onChange([...parts, { amount: '', type: null }])}>
          <Plus className="size-4" aria-hidden /> {t('fight.anotherType')}
        </Btn>
      )}
    </div>
  );
}
