// The DM's characters as a roster: a row each, with the numbers in columns when there is room for them.
import { ChevronRight, Sparkle } from 'lucide-react';
import type { ReactNode } from 'react';
import { bandOf, experienceOf, levelsDue, lifeOf, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { armorMakeup } from '../shared/armor-makeup.ts';
import { useContent } from '../shared/content-context.ts';
import { slotsLeft } from '../shared/slots-left.ts';
import { conditionSign, takesOut } from '../shared/state-signs.ts';
import { effectNames, effectSources } from '../shared/vitals.ts';
import { cn } from '../ui/cn.ts';
import { BAND_TEXT, LIFE_TONE } from '../ui/health.ts';
import { Badge, Bar } from '../ui/kit.tsx';
import { Emblem } from '../ui/mark.tsx';

const MAX_DEATH_SAVES = 3;

/** Emblem, name, hit points, armor class, passive Perception, slots: the header and every row share them. */
const COLUMNS = '@xl:grid-cols-[4.25rem_1.25fr_1.5fr_1.35fr_0.8fr_0.8fr] @xl:gap-x-3 @4xl:gap-x-5';

export interface RosterEntry {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  /** Who plays it. */
  readonly player: string | null
}

interface RowProps extends RosterEntry {
  /** The campaign counts experience points: the total and a level that is due are shown. */
  readonly experience: boolean
  readonly onOpen: () => void
}

/** What an armor class is made of, in one line. */
function Makeup({ character, sheet }: { readonly character: Character, readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { explain, nameOf } = useContent();
  if (Object.hasOwn(sheet.overridden, 'ac')) return <>{t('explain.forced')}</>;
  const parts = armorMakeup(explain(character, { kind: 'ac' }));
  if (parts === null) return null;
  if (parts.length === 0) return <>{t('party.unarmored')}</>;
  const names = parts.map(({ part, ref }) => {
    if (ref === null) return t(`explain.${part}` as MessageKey);
    return part === 'ability' ? t(`abilityName.${ref}` as MessageKey) : nameOf(ref, locale);
  });
  return <>{names.join(' + ')}</>;
}

/** What is on a character, as words: how it fares first, then what it is under. */
function States({ character, max, experience }: { readonly character: Character, readonly max: number | null, readonly experience: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const life = max === null ? undefined : lifeOf(character, max);
  const bloodied = max !== null && life === undefined && bandOf(Math.max(0, max - character.hp.damage), max) === 'bloodied';
  const concentration = character.concentration ? nameOf(character.concentration.spell, locale) : null;
  // The spell it concentrates on is said once, as such.
  const on = effectNames(effectSources(character.effects), (id) => nameOf(id, locale)).filter((name) => name !== concentration);
  const { successes, failures } = character.deathSaves;
  const saves = successes + failures === 0 ? '' : ` · ${Math.min(MAX_DEATH_SAVES, successes)}✓ ${Math.min(MAX_DEATH_SAVES, failures)}✗`;
  const conditions = Object.keys(character.conditions).map((id) => ({ id, sign: conditionSign(id) })).toSorted((a, b) => Number(takesOut(b.sign)) - Number(takesOut(a.sign)));
  const words: readonly { readonly key: string, readonly text: ReactNode, readonly tone?: string }[] = [
    ...(life ? [{ key: 'life', text: <Badge tone={LIFE_TONE[life]}>{life === 'dying' ? `${t('death.dying')}${saves}` : t(`death.${life}`)}</Badge> }] : []),
    ...(bloodied ? [{ key: 'band', text: t('fight.band.bloodied'), tone: BAND_TEXT.bloodied }] : []),
    ...(experience && levelsDue(character) > 0 ? [{ key: 'level', text: t('level.due'), tone: 'text-pending' }] : []),
    ...(character.inspiration > 0 ? [{ key: 'inspiration', text: <><Sparkle className="mr-1 inline size-3.5 fill-primary text-primary" aria-hidden />{t('inspiration.box')}</> }] : []),
    ...(concentration ? [{ key: 'concentration', text: t('party.concentrating', { name: concentration }) }] : []),
    ...on.map((name) => ({ key: `effect ${name}`, text: name })),
    ...conditions.map(({ id, sign }) => ({ key: id, text: nameOf(id, locale), tone: sign.tone })),
    ...(character.exhaustion > 0 ? [{ key: 'exhaustion', text: t('party.exhaustion', { n: character.exhaustion }), tone: 'text-error' }] : []),
  ];
  if (words.length === 0) return null;
  return (
    <span className="col-start-2 flex flex-wrap content-start items-center gap-x-3.5 gap-y-1 pt-1 text-sm font-semibold @xl:col-end-[-1] @xl:row-start-2">
      {words.map((w) => (
        <span key={w.key} className={w.tone}>{w.text}</span>
      ))}
    </span>
  );
}

/** A column's name, said with each value: in sight only where the columns are not. */
function Label({ children }: { readonly children: ReactNode }) {
  return <span className="mr-1 text-sm font-normal text-muted-foreground @xl:sr-only">{children}</span>;
}

function Row({ character, sheet, player, experience, onOpen }: RowProps) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  const current = max === null ? null : Math.max(0, max - character.hp.damage);
  const left = sheet ? slotsLeft(character.slots, sheet) : null;
  const classes = character.classes.map((c) => `${nameOf(c.class, locale)} ${c.levels}`).join(' / ');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('grid w-full grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_1fr] items-start gap-x-3 rounded-none border-0 border-b border-border bg-transparent p-0 pb-3 text-left font-normal text-foreground transition-colors hover:bg-card', COLUMNS)}
    >
      <span className="row-span-2 flex" aria-hidden>
        <Emblem arms={character.arms} at="row" />
      </span>
      <span className="col-start-2 row-start-1 block min-w-0 pt-3">
        <span className="block font-serif text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">
          {character.name}
          <ChevronRight className="ml-1 inline size-4 text-muted-foreground" aria-hidden />
        </span>
        <span className="block text-sm text-muted-foreground">
          {classes}
          {experience && ` · ${t('xp.total', { total: experienceOf(character) })}`}
          {/* Who plays it has no room on a narrow list. */}
          <span className="hidden @xl:inline"> · {player ?? t('party.noPlayer')}</span>
        </span>
      </span>
      <span className="col-start-3 row-span-2 row-start-1 flex flex-col items-end pt-3 @xl:contents">
        {current !== null && max !== null && (
          <span className="block text-right tabular-nums @xl:col-start-3 @xl:text-left @xl:row-start-1 @xl:pt-3">
            <span className="sr-only">{t('sheet.hp')}: </span>
            <span className={cn('font-serif text-2xl leading-none font-bold @xl:text-3xl', BAND_TEXT[bandOf(current, max)])}>{current}</span>
            <span className="font-serif text-lg font-semibold text-muted-foreground">/{max}</span>
            {character.hp.temp > 0 && <span className="block text-sm font-semibold text-muted-foreground @xl:ml-2 @xl:inline">{t('party.temp', { n: character.hp.temp })}</span>}
            {/* Around the bar, not on it: a theme's bar lays itself out its own way. */}
            <span className="mt-2 hidden @xl:block">
              <Bar value={current} max={max} temp={character.hp.temp} className="h-2" />
            </span>
          </span>
        )}
        {sheet && (
          <>
            <span className="block text-right @xl:col-start-4 @xl:row-start-1 @xl:pt-3 @xl:text-left">
              <Label>{t('party.ac')}</Label>
              <span className="font-serif text-xl font-semibold tabular-nums @xl:text-3xl @xl:leading-none">{sheet.armorClass}</span>
              <span className="mt-1 hidden text-sm text-muted-foreground @xl:block">
                <Makeup character={character} sheet={sheet} />
              </span>
            </span>
            <span className="block @xl:col-start-5 @xl:row-start-1 @xl:pt-3">
              <Label>{t('party.perceptionShort')}</Label>
              <span className="font-serif font-semibold tabular-nums @xl:text-3xl @xl:leading-none">{sheet.passivePerception}</span>
            </span>
            {left === null ? (
              <span className="hidden text-muted-foreground @xl:col-start-6 @xl:row-start-1 @xl:block @xl:pt-3">
                <span aria-hidden>—</span>
                <span className="sr-only">{t('party.noSlots')}</span>
              </span>
            ) : (
              <span className="block text-right @xl:col-start-6 @xl:row-start-1 @xl:pt-3 @xl:text-left">
                <Label>{t('party.slotsShort')}</Label>
                <span className="font-serif font-semibold tabular-nums @xl:text-3xl @xl:leading-none">{left.left}</span>
                <span className="font-serif text-sm font-semibold text-muted-foreground tabular-nums @xl:text-lg">/{left.total}</span>
                {left.highest !== null && <span className="hidden text-sm text-muted-foreground @xl:mt-1 @xl:block">{t('party.slotsUpTo', { level: left.highest })}</span>}
              </span>
            )}
          </>
        )}
      </span>
      <States character={character} max={max} experience={experience} />
    </button>
  );
}

export function Roster({ rows, experience, onOpen }: { readonly rows: readonly RosterEntry[], readonly experience: boolean, readonly onOpen: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="@container">
      {/* Each value says its own name, so the header is for the eyes alone. */}
      <div className={cn('hidden border-b border-border pb-2 text-sm text-muted-foreground @xl:grid', COLUMNS)} aria-hidden="true">
        <span />
        <span />
        <span>{t('sheet.hp')}</span>
        <span>{t('sheet.ac')}</span>
        <span>{t('party.perception')}</span>
        <span>{t('party.slots')}</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((row) => (
          <li key={row.character.id}>
            <Row {...row} experience={experience} onOpen={() => onOpen(row.character.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
