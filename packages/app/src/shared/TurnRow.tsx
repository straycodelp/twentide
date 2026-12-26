// One thing that can be done in a turn: its name, a line about it, the number to know, the button.
import { ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { overrideKeys, type AttackSheet, type Character, type DerivedSheet } from '@twentide/core';
import { inLanguage } from '../content.ts';
import { useI18n, type Translate } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { Attack } from './Attack.tsx';
import { waysToCast } from './CastSpell.tsx';
import { slotOf } from './PayWays.tsx';
import { Opens } from '../ui/Opens.tsx';
import { useContent } from './content-context.ts';
import { Explain } from './Explain.tsx';
import { slugText } from './outcome.ts';
import { Reminders } from './Reminders.tsx';
import { RichText } from './RichText.tsx';
import { damageWords, diceWords, rollOf, spellNumbers } from './RollText.tsx';
import { signed } from './SheetParts.tsx';
import { casterOf } from './spell-sources.ts';

const NUMBER = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-0.5 rounded-md border-0 bg-transparent p-0 text-center font-serif text-xl font-semibold whitespace-nowrap text-foreground tabular-nums';

/** "8d6 fire", on the line under a name. */
const briefly = (t: Translate, dice: string, type: string | null): string => (type === null ? dice : `${dice} ${slugText(t, 'damage', type)}`);

export interface RowContext {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly disabled: boolean | undefined
}

/** `text` makes the name open it. */
export function Row({ name, lines, cost, number, button, text, off }: {
  readonly name: string
  readonly lines?: readonly string[] | undefined
  /** What pays for it. */
  readonly cost?: string | null | undefined
  readonly number?: ReactNode
  readonly button?: ReactNode
  readonly text?: string | undefined
  readonly off?: boolean | undefined
}) {
  const [open, setOpen] = useState(false);
  const title = <span className={cn('font-semibold', off && 'text-muted-foreground')}>{name}</span>;
  return (
    <li className="border-b border-border py-1.5 last:border-b-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5">
        <div className="flex min-h-11 min-w-0 flex-col justify-center">
          {text ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-7 items-center gap-1.5 border-0 bg-transparent p-0 text-left text-foreground">
              {title}
              <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
            </button>
          ) : (
            title
          )}
          {lines?.map((line) => <span key={line} className="text-sm leading-snug text-muted-foreground">{line}</span>)}
          {cost && <span className={cn('text-sm leading-snug font-medium', off && 'text-muted-foreground')}>{cost}</span>}
        </div>
        <span>{number}</span>
        <span>{button}</span>
      </div>
      {text && open && <RichText text={text} className="pt-1 pb-1 text-sm text-muted-foreground" />}
    </li>
  );
}

export function AttackRow({ attack: a, character, sheet, disabled }: RowContext & { readonly attack: AttackSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const [open, setOpen] = useState(false);
  const name = a.source === null ? t('sheet.unarmed') : nameOf(a.source, locale);
  const range = a.range.long === null ? distance(a.range.normal) : `${distance(a.range.normal)}/${distance(a.range.long)}`;
  const words = (d: AttackSheet['damage']): string | null =>
    d && damageWords(t, diceWords(d.dice, d.bonus), d.type);
  const damage = words(a.damage);
  const twoHanded = words(a.twoHandedDamage);
  return (
    <>
      <Row
        name={name}
        lines={[[a.damage && briefly(t, diceWords(a.damage.dice, a.damage.bonus), a.damage.type), t(a.ranged ? 'sheet.range' : 'sheet.reach', { range })].filter(Boolean).join(' · ')]}
        number={
          <Explain character={character} sheet={sheet} title={t('sheet.toHitOf', { name })} {...(a.source !== null && { target: { kind: 'attack' as const, source: a.source } })} overrideKey={overrideKeys.attackBonus(a.source)} className={NUMBER}>
            {signed(a.attackBonus)}
            {a.source !== null && <Opens className="size-3.5 text-mark" />}
          </Explain>
        }
        button={
          <Btn size="sm" variant="accent" className="min-h-11 min-w-18 font-semibold" disabled={disabled} aria-label={`${t('turn.attack')} ${name}`} onClick={() => setOpen(true)}>
            {t('turn.attack')}
          </Btn>
        }
      />
      {open && (
        <Overlay open onClose={() => setOpen(false)} title={name}>
          <div className="flex flex-col gap-3">
            <p className="m-0 text-lg leading-relaxed">
              {[t('roll.toHit', { bonus: signed(a.attackBonus) }), damage && t('roll.ifHit', { damage }), twoHanded && t('roll.ifHitTwoHanded', { damage: twoHanded })].filter(Boolean).join(' ')}
            </p>
            <Reminders character={character} sheet={sheet} roll="attack" />
            <ul className="m-0 list-none p-0">
              <Attack attack={a} character={character} sheet={sheet} />
            </ul>
          </div>
        </Overlay>
      )}
    </>
  );
}

export function SpellRow({ spell, character, sheet, disabled, payable, onCast }: RowContext & {
  readonly spell: string
  readonly payable: boolean
  readonly onCast: () => void
}) {
  const { t, locale } = useI18n();
  const content = useContent();
  const name = content.nameOf(spell, locale);
  const facts = content.spell(spell);
  const level = facts?.level ?? 0;
  // The least that can pay: with Pact slots a spell is always cast at their level.
  const slot = facts === null ? level : (slotOf(sheet, waysToCast(character, sheet, spell, facts, t, (id) => content.nameOf(id, locale))[0]) ?? level);
  const roll = rollOf(content, character, sheet, spell, slot);
  const numbers = spellNumbers(sheet, spell);
  const cls = casterOf(sheet, spell);
  const texts = content.entry(spell)?.text ?? {};
  const range = inLanguage(texts, locale, (text) => text['range']);
  const about = [
    roll?.dice && (roll.kind === 'heal' ? roll.dice : `${roll.times === undefined ? '' : `${roll.times} × `}${briefly(t, roll.dice, roll.type)}`),
    roll?.kind === 'save' && t('turn.saveOf', { ability: slugText(t, 'ability', roll.ability ?? '') }),
    !roll?.dice && range,
    facts?.concentration && t('conc.title'),
  ].filter(Boolean).join(' · ');
  const cost = !payable ? t('turn.noWay') : level > 0 ? t(slot > level ? 'turn.levelWith' : 'turn.level', { level: String(level), slot: String(slot) }) : null;
  const save = roll?.kind === 'save';
  const attack = roll?.kind === 'attack';
  const number = numbers && (save || attack) && (
    <Explain
      character={character}
      sheet={sheet}
      title={t(save ? 'sheet.saveDc' : 'sheet.spellAttack')}
      {...(cls !== null && { target: { kind: (save ? 'spellDc' : 'spellAttack') as 'spellDc' | 'spellAttack', class: cls } })}
      className={NUMBER}
    >
      {save ? `${t('spells.dc')} ${numbers.saveDc}` : signed(numbers.attackBonus)}
      {cls !== null && <Opens className="size-3.5 text-mark" />}
    </Explain>
  );
  return (
    <Row
      name={name}
      off={!payable}
      lines={about ? [about] : []}
      cost={cost}
      number={number}
      button={
        <Btn size="sm" variant="accent" className="min-h-11 min-w-18 font-semibold" disabled={disabled || !payable} aria-label={`${t('cast.button')} ${name}`} onClick={onCast}>
          {t('cast.button')}
        </Btn>
      }
    />
  );
}
