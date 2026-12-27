// What the tabs of a sheet are made of.
import { ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { conditionRolls, overrideKeys, type Character, type DerivedSheet, type ProficiencyLevel, type SpellcastingSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, SectionTitle, Warning } from '../ui/kit.tsx';
import { Opens } from '../ui/Opens.tsx';
import { staleParams } from './key-label.ts';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import { ABILITIES, ScoresEdit } from './EditCharacter.tsx';
import { Explain } from './Explain.tsx';
import { SkillMadeOf } from './MadeOf.tsx';
import { slugText } from './outcome.ts';
import { conditionTone } from './state-signs.ts';
import type { Send } from './Play.tsx';
import { Reminders } from './Reminders.tsx';
import { RollLine } from './RollMark.tsx';
import { skillMark } from './roll-mark.ts';
import { RichText } from './RichText.tsx';

export const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function Part({ title, children }: { readonly title: string, readonly children: ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </section>
  );
}

export interface SheetContext {
  readonly character: Character
  readonly sheet: DerivedSheet
  /** Given, a number can be fixed by the DM. */
  readonly force?: Send | undefined
}

const CHIP = 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-sunken px-3 text-sm';
const CHIP_BUTTON = `${CHIP} font-normal text-foreground hover:border-primary/60`;
const CHIP_VALUE = 'font-serif text-lg leading-none font-semibold tabular-nums';
const ABILITY_TILE = 'flex flex-col items-center gap-1 rounded-lg border border-border bg-sunken px-2 py-3 text-center font-normal text-foreground hover:border-primary/60';
const CHECKS = 'm-0 grid list-none grid-cols-1 gap-x-6 p-0 sm:grid-cols-2';
const CHECK = 'flex min-h-11 items-center gap-2 rounded-none border-0 border-b border-border/60 bg-transparent px-1 text-left font-normal text-foreground hover:bg-secondary';

const NUMBER_LINE = 'flex h-full min-h-12 items-center justify-between gap-2 rounded-lg border border-border bg-sunken px-3 text-left font-normal text-foreground hover:border-primary/60';

export function AbilitiesTab({ character, sheet, force, edit, send, disabled }: SheetContext & { readonly edit: boolean, readonly send?: Send | undefined, readonly disabled?: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf, rules } = useContent();
  const hindered = conditionRolls(Object.keys(character.conditions), 'skill', rules);
  const skills = sheet.skills.map((s) => ({ ...s, mark: skillMark(s.rolls, hindered) }));
  const name = (a: string): string => t(`ability.${a}` as MessageKey);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {ABILITIES.map((a) => (
          <Explain key={a} character={character} sheet={sheet} title={name(a)} overrideKey={`ability.${a}`} send={force} block className={ABILITY_TILE}>
            <span className="text-sm text-muted-foreground">{name(a)}</span>
            <span className="figure-value font-serif text-3xl leading-none font-semibold tabular-nums">{signed(sheet.abilities[a].modifier)}</span>
            <span className="rounded-md border border-border px-3 text-sm tabular-nums">{sheet.abilities[a].score}</span>
          </Explain>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Explain character={character} sheet={sheet} title={t('sheet.proficiency')} overrideKey="proficiency" send={force} block className={NUMBER_LINE}>
          <span className="text-sm text-muted-foreground">{t('sheet.proficiency')}</span>
          <span className="figure-value font-serif text-xl font-semibold tabular-nums">{signed(sheet.proficiencyBonus)}</span>
        </Explain>
        <Explain character={character} sheet={sheet} title={t('sheet.passivePerception')} target={{ kind: 'passivePerception' }} overrideKey="passivePerception" send={force} block className={NUMBER_LINE}>
          <span className="text-sm text-muted-foreground">{t('sheet.passivePerception')}</span>
          <span className="figure-value font-serif text-xl font-semibold tabular-nums">{sheet.passivePerception}</span>
        </Explain>
      </div>
      {edit && send && <ScoresEdit character={character} send={send} disabled={disabled} />}
      <Part title={t('sheet.saves')}>
        <Reminders character={character} sheet={sheet} roll="save" />
        <ul className={CHECKS}>
          {ABILITIES.map((a) => (
            <li key={a}>
              <Explain character={character} sheet={sheet} title={`${t('sheet.saves')}: ${name(a)}`} target={{ kind: 'save', ability: a }} overrideKey={`save.${a}`} send={force} block className={CHECK}>
                <Check name={name(a)} bonus={sheet.saves[a].bonus} level={sheet.saves[a].proficient ? 'proficient' : 'none'} />
              </Explain>
            </li>
          ))}
        </ul>
      </Part>
      <Part title={t('sheet.skills')}>
        <Reminders character={character} sheet={sheet} roll="check" />
        <ul className={CHECKS}>
          {skills.map((s) => (
            <li key={s.id}>
              <Explain character={character} sheet={sheet} title={nameOf(s.id, locale)} target={{ kind: 'skill', id: s.id }} overrideKey={`skill.${s.id}`} level={{ key: overrideKeys.skillLevel(s.id), current: s.level }} send={force} roll={s.mark} block className={CHECK}>
                <Check name={`${nameOf(s.id, locale)} (${name(s.ability)})`} bonus={s.bonus} level={s.level} line={<><SkillMadeOf character={character} target={{ kind: 'skill', id: s.id }} className="text-[0.8125rem] leading-snug text-muted-foreground" />{s.mark && <RollLine mark={s.mark} />}</>} />
              </Explain>
            </li>
          ))}
        </ul>
      </Part>
      <Defenses sheet={sheet} />
    </>
  );
}

/** An empty dot, a half full one, a full one, and a full one with a ring around it. */
const DOTS: Readonly<Record<ProficiencyLevel, { readonly look: string, readonly label: MessageKey | null }>> = {
  none: { look: 'border-muted-foreground/50', label: null },
  half: { look: 'border-mark bg-[linear-gradient(90deg,var(--mark)_50%,transparent_50%)]', label: 'sheet.halfProficiency' },
  proficient: { look: 'border-mark bg-mark', label: 'sheet.proficient' },
  expertise: { look: 'border-mark bg-mark ring-2 ring-mark ring-offset-2 ring-offset-card', label: 'sheet.expertise' },
};

function Check({ name, bonus, level, line }: {
  readonly name: string
  readonly bonus: number
  readonly level: ProficiencyLevel
  /** What the bonus is made of, and how the roll is made. */
  readonly line?: ReactNode
}) {
  const { t } = useI18n();
  const { look, label } = DOTS[level];
  return (
    <>
      <span className={cn('size-2.5 shrink-0 rounded-full border', look)} role="img" aria-label={label === null ? undefined : t(label)} title={label === null ? undefined : t(label)} />
      <span className="flex min-w-0 flex-1 flex-col">
        {name}
        {line}
      </span>
      <span className="figure-value font-serif text-xl font-semibold tabular-nums">{signed(bonus)}</span>
      <Opens className="size-3.5 text-mark" />
    </>
  );
}

export function SpellsTab({ character, sheet, force, after }: SheetContext & { readonly after?: ((caster: SpellcastingSheet) => ReactNode) | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  return (
    <div className="casts">
      {sheet.spellcasting.map((c) => (
        <div key={c.class} className="cast">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h4 className="m-0 mr-auto font-serif text-xl font-semibold">{nameOf(c.class, locale)}</h4>
            <span className={CHIP}>
              <span className="sr-only">{t('sheet.ability')}</span>
              <strong className={CHIP_VALUE}>{t(`ability.${c.ability}` as MessageKey)}</strong>
            </span>
            <Explain character={character} sheet={sheet} title={t('sheet.saveDc')} target={{ kind: 'spellDc', class: c.class }} overrideKey={overrideKeys.spellDc(c.class)} send={force} className={CHIP_BUTTON}>
              <span className="text-muted-foreground">{t('spells.dc')}</span>
              <strong className={CHIP_VALUE}>{c.saveDc}</strong>
              <Opens className="size-3.5 text-mark" />
            </Explain>
            <Explain character={character} sheet={sheet} title={t('sheet.spellAttack')} target={{ kind: 'spellAttack', class: c.class }} overrideKey={overrideKeys.spellAttack(c.class)} send={force} className={CHIP_BUTTON}>
              <span className="text-muted-foreground">{t('spells.attack')}</span>
              <strong className={CHIP_VALUE}>{signed(c.attackBonus)}</strong>
              <Opens className="size-3.5 text-mark" />
            </Explain>
          </div>
          {after?.(c)}
        </div>
      ))}
    </div>
  );
}

function Defenses({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const lines = (['resistance', 'immunity', 'vulnerability'] as const)
    .filter((kind) => sheet.defenses[kind].length > 0)
    .map((kind) => [t(`sheet.${kind}`), sheet.defenses[kind].map((d) => slugText(t, 'damage', d)).join(', ')] as const);
  if (sheet.conditionImmunities.length > 0) lines.push([t('sheet.conditionImmunities'), sheet.conditionImmunities.map((c) => nameOf(c, locale)).join(', ')]);
  if (lines.length === 0) return null;
  return (
    <Part title={t('sheet.defenses')}>
      <Lines lines={lines} />
    </Part>
  );
}

export function ProficienciesTab({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const kinds = [
    ['armor', 'sheet.armor'],
    ['weapon', 'sheet.weapons'],
    ['tool', 'sheet.tools'],
    ['language', 'sheet.languages'],
  ] as const;
  const known = kinds
    .filter(([kind]) => sheet.proficiencies[kind].length > 0)
    .map(([kind, label]) => [t(label), sheet.proficiencies[kind].map((id) => nameOf(id, locale))] as const);
  const moves: (readonly [string, string])[] = [
    ...Object.entries(sheet.movement).map(([mode, n]) => [slugText(t, 'move', mode), distance(n)] as const),
    ...Object.entries(sheet.senses).map(([sense, n]) => [slugText(t, 'sense', sense), distance(n)] as const),
  ];
  if (sheet.size !== null) moves.push([t('sheet.size'), slugText(t, 'size', sheet.size)]);
  return (
    <>
      <Part title={t('sheet.proficiencies')}>
        <Lines lines={known} />
      </Part>
      {moves.length > 0 && (
        <Part title={t('sheet.sensesAndSpeeds')}>
          <Lines lines={moves} />
        </Part>
      )}
    </>
  );
}

/** Labelled facts as cards; a list of values shows one badge each. */
export function Lines({ lines }: { readonly lines: readonly (readonly [string, string | readonly string[]])[] }) {
  return (
    <dl className="m-0 grid gap-2 sm:grid-cols-2">
      {lines.map(([label, value]) => (
        <div key={label} className="rounded-md border border-border px-3 py-2">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="m-0 mt-1 flex flex-wrap gap-1">
            {typeof value === 'string' ? value : value.map((v) => <Badge key={v}>{v}</Badge>)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Entries by name; each opens on its text. */
export function EntryList({ ids, sheet, action, mark }: {
  readonly ids: readonly string[]
  readonly sheet: DerivedSheet
  /** A control beside an entry's name. */
  readonly action?: ((id: string) => ReactNode) | undefined
  /** A badge beside an entry's name. */
  readonly mark?: ((id: string) => ReactNode) | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf, descOf } = useContent();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {ids.map((id) => {
        const desc = descOf(id, locale);
        const name = nameOf(id, locale);
        const spend = sheet.spends[id];
        const pool = spend && sheet.resources.find((r) => r.id === spend.resource);
        const numbers = [
          ...(sheet.featureValues[id] ?? []).map((v) => `${slugText(t, 'value', v.name)} ${v.value}`),
          ...(spend && pool ? [t(spend.own === 'first' ? 'sheet.costsAfterUses' : spend.own === 'too' ? 'sheet.costsWithUse' : 'sheet.costs', { n: spend.cost, pool: resourceName(t, (x) => nameOf(x, locale), pool) })] : []),
        ];
        const badges = (
          <>
            {mark?.(id)}
            {numbers.map((n) => <Badge key={n}>{n}</Badge>)}
          </>
        );
        const control = action?.(id);
        return (
          <li key={id} className="rounded-md border border-border">
            <div className="flex items-center gap-2">
              {desc ? (
                <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)} className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-2 border-0 bg-transparent px-3 text-left font-medium text-foreground">
                  <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open === id && 'rotate-90')} aria-hidden />
                  <span className="flex-1">{name}</span>
                  {badges}
                </button>
              ) : (
                <p className="m-0 flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-2 px-3 font-medium">
                  <span className="flex-1">{name}</span>
                  {badges}
                </p>
              )}
              {control && <span className="shrink-0 pr-2">{control}</span>}
            </div>
            {desc && open === id && <RichText text={desc} className="border-t border-border px-3 py-2 text-sm text-muted-foreground" />}
          </li>
        );
      })}
    </ul>
  );
}

/** A titled list of entries; nothing when there are none. */
export function Entries({ title, ...list }: { readonly title: string } & Parameters<typeof EntryList>[0]) {
  if (list.ids.length === 0) return null;
  return (
    <Part title={title}>
      <EntryList {...list} />
    </Part>
  );
}

export function Warnings({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  if (sheet.warnings.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {sheet.warnings.map((w, i) => {
        const spell = w.code === 'invalidSpell' && { spell: nameOf(String(w.params['spell']), locale), class: nameOf(String(w.params['class']), locale) };
        const params = { speed: distance(10), ...w.params, ...(typeof w.params['item'] === 'string' && { item: nameOf(w.params['item'], locale) }), ...(w.code.startsWith('granted') && { id: nameOf(String(w.params['id']), locale) }), ...(w.code === 'overrideStale' && staleParams(t, nameOf, w.params, locale)), ...spell };
        return <Warning key={`${w.code}-${i}`}>{slugText(t, 'warn', w.code) === w.code ? t('warn.other', { code: w.code }) : t(`warn.${w.code}` as MessageKey, params)}</Warning>;
      })}
    </div>
  );
}

/** What weighs on the character now: dying, exhaustion, conditions. */
export function State({ character, down }: { readonly character: Character, readonly down: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { successes, failures } = character.deathSaves;
  const conditions = Object.keys(character.conditions);
  if (!down && failures < 3 && character.exhaustion === 0 && conditions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {failures >= 3 ? <Badge tone="down">{t('play.dead')}</Badge> : null}
      {down && failures < 3 && <Badge tone={successes >= 3 ? 'success' : 'down'}>{t('play.down', { successes: String(successes), failures: String(failures) })}</Badge>}
      {character.exhaustion > 0 && <Badge tone="error">{t('play.exhaustion', { level: String(character.exhaustion) })}</Badge>}
      {conditions.map((id) => (
        <Badge tone={conditionTone(id)} key={id}>
          {nameOf(id, locale)}
        </Badge>
      ))}
    </div>
  );
}
