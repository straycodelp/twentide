// The row of who plays, opened on their own phone: what they are at, and what they can do.
import { ChevronUp } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import type { Arms, Initiative } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Bar, Pips } from '../ui/kit.tsx';
import { Mark } from '../ui/mark.tsx';
import { Opens } from '../ui/Opens.tsx';
import { ACTIVATIONS, type Activation } from './activation.ts';
import { useContent } from './content-context.ts';
import { DeathSaves, isDown } from './DeathSaves.tsx';
import { Explain } from './Explain.tsx';
import { QuickActions } from './QuickActions.tsx';
import { conditionSign, SPELL_SIGN, takesOut, type Sign } from './state-signs.ts';
import { TurnActions, type TurnProps } from './TurnActions.tsx';
import { effectNames, effectSources } from './vitals.ts';

/** On the colour of the character, written in the card's: themes are tested for it. */
const filled = (arms: Arms | undefined): CSSProperties => ({ backgroundColor: arms ? `var(--arms-${arms.colour})` : 'var(--foreground)' });

const VALUE = 'rounded-md border-0 bg-transparent p-0 flex items-center gap-0.5 text-center font-serif text-3xl leading-none font-semibold text-card tabular-nums focus-visible:outline-card';

/** With `onClose` it is another's turn: it opens on the reactions, with what a hit or a cure needs. */
export function TurnPanel({ name, arms, initiative, onClose, ...props }: TurnProps & {
  readonly name: string
  readonly arms: Arms | undefined
  readonly initiative: Initiative
  readonly onClose?: (() => void) | undefined
}) {
  const { character, sheet, send, disabled } = props;
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const [tab, setTab] = useState<Activation>(onClose ? 'reaction' : 'action');
  const down = isDown(character, sheet);
  const max = sheet.hitPoints.max + character.hp.bonusMax;
  const left = Math.max(0, max - character.hp.damage);
  const slots = [
    ...sheet.spellSlots.map((total, i) => ({ label: t('sheet.slotLevel', { level: String(i + 1) }), level: i + 1, total, used: character.slots.used[String(i + 1)] ?? 0 })),
    ...(sheet.pactSlots ? [{ label: t('play.pactSlots', { level: String(sheet.pactSlots.level) }), level: sheet.pactSlots.level, total: sheet.pactSlots.count, used: character.slots.pactUsed }] : []),
  ].filter((s) => s.total > 0);
  const focus = character.concentration && nameOf(character.concentration.spell, locale);
  const states: readonly { readonly name: string, readonly sign: Sign }[] = [
    ...Object.keys(character.conditions).map((id) => ({ name: nameOf(id, locale), sign: conditionSign(id) })).toSorted((a, b) => Number(takesOut(b.sign)) - Number(takesOut(a.sign))),
    ...(character.exhaustion > 0 ? [{ name: t('play.exhaustion', { level: String(character.exhaustion) }), sign: conditionSign('srd52:condition/exhaustion') }] : []),
    // The spell held is named once, as what is concentrated on.
    ...effectNames(effectSources(character.effects), (id) => nameOf(id, locale)).filter((name) => name !== focus).map((name) => ({ name, sign: SPELL_SIGN })),
    ...(focus ? [{ name: t('turn.concentrating', { spell: focus }), sign: SPELL_SIGN }] : []),
  ];
  return (
    <div className="your-turn flex w-full min-w-0 flex-col text-card" style={filled(arms)}>
      <div className="flex items-center gap-3 px-4 pt-3">
        <span className="font-serif text-2xl font-semibold tabular-nums">{initiative}</span>
        {arms && <Mark arms={arms} className="[&>path]:stroke-current" />}
        <strong className="min-w-0 font-serif text-2xl leading-tight font-semibold wrap-break-word">{onClose ? name : t('turn.yours', { name })}</strong>
        {onClose && (
          <button type="button" className="ml-auto inline-flex size-11 min-h-0 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-card focus-visible:outline-card" aria-expanded aria-label={t('turn.close', { name })} onClick={onClose}>
            <ChevronUp className="size-6" aria-hidden />
          </button>
        )}
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-5 px-4 pt-3">
        <div className="flex flex-col gap-1.5">
          <span>
            <b className="font-serif text-3xl leading-none font-semibold tabular-nums">{left}</b>
            <span className="text-sm">/{max} {t('turn.hp')}</span>
            {character.hp.temp > 0 && <span className="ml-2 text-sm font-semibold">{t('party.temp', { n: character.hp.temp })}</span>}
          </span>
          <Bar plain value={left} max={max} />
        </div>
        <span className="flex flex-col items-center gap-1">
          <Explain character={character} sheet={sheet} title={t('sheet.ac')} target={{ kind: 'ac' }} className={VALUE}>
            {sheet.armorClass}
            <Opens className="size-4 text-current" />
          </Explain>
          <small className="text-sm">{t('turn.ac')}</small>
        </span>
        {sheet.speed !== null && (
          <span className="flex flex-col items-center gap-1">
            <Explain character={character} sheet={sheet} title={t('sheet.speed')} target={{ kind: 'speed' }} className={VALUE}>
              {distance(sheet.speed)}
              <Opens className="size-4 text-current" />
            </Explain>
            <small className="text-sm">{t('sheet.speed')}</small>
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1 px-4 pt-2 pb-3 text-sm font-semibold">
        {slots.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4">
            <span>{t('turn.slots')}</span>
            {slots.map((s) => (
              <span key={s.label} className="flex items-center gap-1">
                <span aria-hidden>{t('turn.slotShort', { level: s.level })}</span>
                <Pips plain size="sm" label={s.label} max={s.total} used={Math.min(s.used, s.total)} />
              </span>
            ))}
          </div>
        )}
        {states.length > 0 && (
          // The signs of the other rows, beside their names: here they are learnt. In the colour of the text, the only one that reads on a character's.
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
            {states.map(({ name: word, sign: { icon: Icon } }) => (
              <li key={word} className="flex items-center gap-1.5">
                <Icon className="size-4.5 shrink-0" aria-hidden />
                {word}
              </li>
            ))}
          </ul>
        )}
      </div>
      {onClose && (
        <div className="mx-3 mb-3 text-foreground">
          <QuickActions character={character} max={max} send={send} disabled={disabled} />
        </div>
      )}
      {!down && (
        // A pixel under the panel: on a screen with fractions of a pixel a line would show between them.
        <div className="mx-3 -mb-px flex gap-1" role="group" aria-label={t('turn.what')}>
          {ACTIVATIONS.map((a) => (
            <button key={a} type="button" aria-pressed={a === tab} onClick={() => setTab(a)} className={cn('joined min-h-11 flex-1 rounded-t-md rounded-b-none border-0 px-1 font-semibold transition-none focus-visible:outline-card', a === tab ? 'bg-card text-foreground' : 'bg-transparent text-card')}>
              {t(a === 'bonus' ? 'actions.bonusShort' : `actions.${a}`)}
            </button>
          ))}
        </div>
      )}
      <div className={cn('mx-3 mb-3 rounded-b-md bg-card px-3 text-foreground', down && 'rounded-t-md py-3')}>
        {down ? <DeathSaves character={character} sheet={sheet} send={send} disabled={disabled === true} /> : <div key={tab} className="arrives"><TurnActions activation={tab} {...props} /></div>}
      </div>
    </div>
  );
}
