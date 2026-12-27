// The head of a sheet: who the character is, and the numbers a table asks for at every turn. It is short, so that on a
// phone the tabs under it are in the first screen; what is needed seldom is in the overview or behind "Edit".
import { useState, type ReactNode } from 'react';
import { bandOf, conditionRolls, type Character, type DerivedSheet, type ExplainTarget } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { BAND_TEXT } from '../ui/health.ts';
import { Bar, Btn } from '../ui/kit.tsx';
import { Opens } from '../ui/Opens.tsx';
import { ArmsPicker } from './ArmsPicker.tsx';
import { LevelControl } from './choices/LevelControl.tsx';
import { classLine } from './class-line.ts';
import { useContent } from './content-context.ts';
import { OriginsEdit, TextEdit } from './EditCharacter.tsx';
import { ExperienceLine } from './ExperienceLine.tsx';
import { Explain } from './Explain.tsx';
import { Inspiration } from './Inspiration.tsx';
import { ArmorMadeOf } from './MadeOf.tsx';
import type { Send } from './Play.tsx';
import { RollCorner } from './RollMark.tsx';
import { markOf, type RollMark } from './roll-mark.ts';
import { DeathSaves, isDown } from './DeathSaves.tsx';
import { HitPointButtons, QuickActions, type HitPointMode } from './QuickActions.tsx';
import { State, signed } from './SheetParts.tsx';

const TILE = 'rounded-lg border border-border bg-sunken font-normal text-foreground hover:border-primary/60';
const LABEL = 'text-[0.8125rem] leading-tight text-muted-foreground';
/** A label and its number on one line; as many in a row as fit. */
const CHIP = `${TILE} flex h-full min-h-11 items-center justify-center gap-1.5 px-1.5`;

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly isDm: boolean
  readonly edit: boolean
  readonly force: Send | undefined
  readonly experience: boolean
  readonly onToggle: (() => void) | undefined
}

export function SheetHead(props: Props) {
  const { character, sheet, send, disabled, edit, experience } = props;
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  const [asked, setAsked] = useState<HitPointMode | null>(null);
  const down = sheet !== null && isDown(character, sheet);
  return (
    <header className="sheet-head flex flex-col gap-2.5">
      <Identity {...props} />
      {edit && <LevelControl character={character} send={send} disabled={disabled} />}
      {experience && <ExperienceLine character={character} send={send} disabled={disabled} />}
      {sheet && max !== null && <Vitals {...props} sheet={sheet} max={max} onAsk={setAsked} />}
      {send && <QuickActions character={character} max={max} send={send} disabled={disabled} asked={asked} onAsked={setAsked} />}
      <State character={character} down={down && !send} />
      {/* At 0 hit points one thing is left to do, and it takes the place of what is not rolled. */}
      {sheet && down && send && <div className="rounded-lg border border-border bg-sunken px-3 pt-1 pb-3"><DeathSaves character={character} sheet={sheet} send={send} disabled={disabled === true} /></div>}
      {sheet && !(down && send) && <Numbers {...props} sheet={sheet} />}
    </header>
  );
}

function Identity({ character, send, disabled, edit, onToggle }: Props) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const total = character.classes.reduce((sum, c) => sum + c.levels, 0);
  const facts = [
    nameOf(character.species, locale),
    classLine(content, character.classes, locale),
    // One class says the level by itself.
    ...(character.classes.length > 1 ? [t('sheet.level', { level: total })] : []),
    ...(character.background ? [nameOf(character.background, locale)] : []),
  ];
  return (
    <div className="flex items-start gap-3">
      <ArmsPicker character={character} send={onToggle === undefined ? undefined : send} disabled={disabled} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          {edit && send ? (
            <div className="min-w-0 flex-1"><TextEdit character={character} field="name" send={send} disabled={disabled} /></div>
          ) : (
            <h3 className="m-0 min-w-0 font-serif text-[1.6rem] leading-tight font-semibold text-balance wrap-break-word">{character.name}</h3>
          )}
          {onToggle && (
            <Btn variant={edit ? 'primary' : 'outline'} aria-pressed={edit} onClick={onToggle} className={cn('px-3 text-sm', !edit && '-mt-2.5 -mb-0.5')}>
              {t(edit ? 'edit.done' : 'edit.title')}
            </Btn>
          )}
        </div>
        {edit && send ? <OriginsEdit character={character} send={send} disabled={disabled} /> : <Facts facts={facts} />}
      </div>
    </div>
  );
}

/** Hit points and armor class, the two numbers asked for most. */
function Vitals({ character, sheet, send, disabled, force, max, onAsk }: Props & { readonly sheet: DerivedSheet, readonly max: number, readonly onAsk: (mode: HitPointMode) => void }) {
  const { t } = useI18n();
  const current = Math.max(0, max - character.hp.damage);
  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-1.5">
      <Explain character={character} sheet={sheet} title={t('sheet.hp')} overrideKey="hpMax" send={force} top={send && ((close) => <HitPointButtons disabled={disabled} onAsk={(mode) => { close(); onAsk(mode); }} />)} correctName={t('sheet.hpMax')} block className={cn(TILE, 'h-full px-3 py-2')}>
        <span className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="flex items-baseline gap-1 font-serif tabular-nums">
              <span className={cn('text-3xl leading-none font-semibold', BAND_TEXT[bandOf(current, max)])}>{current}</span>
              <span className="text-lg leading-none text-muted-foreground">/ {max}</span>
            </span>
            <span className={cn(LABEL, 'ml-auto')}>{t('sheet.hp')}</span>
          </span>
          <Bar value={current} max={max} temp={character.hp.temp} />
          {character.hp.temp > 0 && <span className="text-[0.8125rem] leading-tight">{t('party.temp', { n: character.hp.temp })}</span>}
        </span>
      </Explain>
      <Explain character={character} sheet={sheet} title={t('sheet.ac')} target={{ kind: 'ac' }} overrideKey="ac" send={force} block className={cn(TILE, 'h-full px-1 py-1.5')}>
        <span className="flex flex-col items-center gap-0.5 text-center">
          <span className={LABEL}>{t('sheet.ac')}</span>
          <span className="flex items-center gap-1 font-serif text-3xl leading-none font-semibold tabular-nums">
            <span className="figure-value">{sheet.armorClass}</span>
            <Opens className="size-4 text-mark" />
          </span>
          <ArmorMadeOf character={character} sheet={sheet} className="text-[0.8125rem] leading-tight text-balance" />
        </span>
      </Explain>
    </div>
  );
}

function Numbers({ character, sheet, send, disabled, isDm, force }: Props & { readonly sheet: DerivedSheet }) {
  const { t, distance } = useI18n();
  const { rules } = useContent();
  const initiative = markOf([...sheet.initiativeRolls, ...conditionRolls(Object.keys(character.conditions), 'initiative', rules)]);
  const chip = (title: string, key: string, target: ExplainTarget | undefined, value: ReactNode, roll: RollMark | null = null) => (
    <span className="flex-auto">
      <Explain character={character} sheet={sheet} title={title} target={target} overrideKey={key} send={force} roll={roll} block className={CHIP}>
        {roll && <RollCorner mark={roll} />}
        <span className={LABEL}>{title}</span>
        <span className="flex items-center font-serif text-xl leading-none font-semibold whitespace-nowrap tabular-nums">
          <span className="figure-value">{value}</span>
          {target && <Opens className="size-3.5 text-mark" />}
        </span>
      </Explain>
    </span>
  );
  return (
    <div className="flex flex-wrap gap-1.5">
      {chip(t('sheet.initiative'), 'initiative', { kind: 'initiative' }, signed(sheet.initiative), initiative)}
      {sheet.speed !== null && chip(t('sheet.speed'), 'speed', { kind: 'speed' }, distance(sheet.speed))}
      <span className="flex-auto">
        <Inspiration character={character} sheet={sheet} send={send} disabled={disabled} isDm={isDm} className={CHIP} />
      </span>
    </div>
  );
}

/**
 * A line of facts that breaks between them. Each carries its separator to its left, where the start of a line clips it,
 * so no line begins or ends with one.
 */
function Facts({ facts }: { readonly facts: readonly string[] }) {
  return (
    <div className="overflow-hidden text-sm leading-snug text-muted-foreground">
      <ul className="m-0 -ml-3.5 flex list-none flex-wrap p-0">
        {facts.map((fact, i) => (
          <li key={i} className="relative pl-3.5 before:absolute before:left-1.25 before:content-['·']">
            {fact}
          </li>
        ))}
      </ul>
    </div>
  );
}
