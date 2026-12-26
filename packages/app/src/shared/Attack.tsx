// One attack of the sheet: its bonus, its damage and its properties.
import { overrideKeys, type AttackSheet, type DamageSheet } from '@twentide/core';
import { useI18n, type Translate } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { Opens } from '../ui/Opens.tsx';
import { Explain } from './Explain.tsx';
import { slugText } from './outcome.ts';
import { signed, type SheetContext } from './SheetParts.tsx';

const damageText = (t: Translate, d: DamageSheet): string => `${d.dice}${d.bonus === 0 ? '' : d.bonus > 0 ? `+${d.bonus}` : d.bonus} ${slugText(t, 'damage', d.type)}`;

export function Attack({ attack: a, character, sheet, force }: SheetContext & { readonly attack: AttackSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const name = a.source === null ? t('sheet.unarmed') : nameOf(a.source, locale);
  const range = a.range.long === null ? distance(a.range.normal) : `${distance(a.range.normal)}/${distance(a.range.long)}`;
  const details = [
    a.ranged ? t('sheet.range', { range }) : t('sheet.reach', { range }),
    a.twoHandedDamage && t('sheet.twoHanded', { damage: damageText(t, a.twoHandedDamage) }),
    a.offHand && t('sheet.offHand'),
    !a.proficient && t('sheet.notProficient'),
    ...a.properties.map((p) => nameOf(p, locale)),
    a.mastery && t('sheet.mastery', { name: nameOf(a.mastery, locale) }),
  ].filter(Boolean);
  const toHit = <span className="font-serif text-xl font-semibold tabular-nums">{t('sheet.toHit', { bonus: signed(a.attackBonus) })}</span>;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-sunken p-4">
      <div className="flex items-start justify-between gap-3">
        <strong className="font-serif text-xl font-semibold">{name}</strong>
        <Explain
          character={character}
          sheet={sheet}
          title={name}
          {...(a.source !== null && { target: { kind: 'attack' as const, source: a.source } })}
          overrideKey={overrideKeys.attackBonus(a.source)}
          send={force}
          className="rounded-md border-0 bg-transparent p-0 font-normal text-foreground"
        >
          <span className="flex items-center gap-1">
            {toHit}
            {a.source !== null && <Opens className="size-3.5 text-mark" />}
          </span>
        </Explain>
      </div>
      {a.damage && (
        <Explain character={character} sheet={sheet} title={t('sheet.damageOf', { name })} overrideKey={overrideKeys.attackDamage(a.source)} send={force} className="rounded-md border-0 bg-transparent p-0 text-left text-lg font-semibold text-foreground tabular-nums">
          {damageText(t, a.damage)}
        </Explain>
      )}
      <span className="text-sm text-muted-foreground">{details.join(' · ')}</span>
    </li>
  );
}
