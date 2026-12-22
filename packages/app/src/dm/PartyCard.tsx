import { Sparkle, Sparkles } from 'lucide-react';
import { experienceOf, levelsDue, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Bar } from '../ui/kit.tsx';
import { Emblem } from '../ui/mark.tsx';

const MAX_DEATH_SAVES = 3;

/** The slots a character has left, all levels and Pact Magic together; null when it has none. */
export function slotsLeft(character: Character, sheet: DerivedSheet): number | null {
  const levels = sheet.spellSlots.reduce((sum, total, i) => sum + Math.max(0, total - (character.slots.used[String(i + 1)] ?? 0)), 0);
  const pact = sheet.pactSlots ? Math.max(0, sheet.pactSlots.count - character.slots.pactUsed) : 0;
  const total = sheet.spellSlots.reduce((sum, n) => sum + n, 0) + (sheet.pactSlots?.count ?? 0);
  return total === 0 ? null : levels + pact;
}

function Figure({ label, value }: { readonly label: string, readonly value: string | number }) {
  return (
    <div className="rounded-md bg-sunken py-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 font-serif text-xl font-semibold">{value}</dd>
    </div>
  );
}

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  readonly player: string | null
  /** The campaign counts experience points: the total and a level that is due are shown. */
  readonly experience?: boolean
  readonly onOpen: () => void
}

/** One character at a glance: hit points, the three numbers a DM looks for, and what is on them. */
export function PartyCard({ character, sheet, player, experience = false, onOpen }: Props) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  const current = max === null ? null : Math.max(0, max - character.hp.damage);
  const down = current === 0;
  const left = sheet ? slotsLeft(character, sheet) : null;
  const conditions = Object.keys(character.conditions);
  const concentration = character.concentration ? nameOf(character.concentration.spell, locale) : null;
  // What else is on the character: forms of a feature, spells held by someone else, rulings; each name once.
  const on = [...new Set(Object.values(character.effects).map((e) => (e.source.kind === 'custom' ? e.source.name : nameOf(e.source.entry, locale))))].filter((name) => name !== concentration);
  const due = experience && levelsDue(character) > 0;
  const line = [character.classes.map((c) => `${nameOf(c.class, locale)} ${c.levels}`).join(' / '), experience ? t('xp.total', { total: experienceOf(character) }) : null, player].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('flex flex-col items-stretch gap-3 rounded-lg border bg-card p-4 text-left text-foreground font-normal transition-colors hover:border-primary/60', down ? 'border-error' : 'border-border')}
    >
      <div className="flex items-center gap-3">
        <Emblem arms={character.arms} at="card" />
        <div className="min-w-0 flex-1">
          <p className="m-0 font-serif text-xl font-semibold">{character.name}</p>
          <p className="m-0 text-sm text-muted-foreground">{line}</p>
        </div>
      </div>
      {current !== null && max !== null && (
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span className={cn('font-semibold tabular-nums', down && 'text-error')}>
              {down ? t('party.down', { saves: `${Math.min(MAX_DEATH_SAVES, character.deathSaves.successes)}✓ ${Math.min(MAX_DEATH_SAVES, character.deathSaves.failures)}✗` }) : t('party.hp', { current, max })}
            </span>
            {character.hp.temp > 0 && <span className="text-muted-foreground">{t('party.temp', { n: character.hp.temp })}</span>}
          </div>
          <Bar value={current} max={max} temp={character.hp.temp} />
        </div>
      )}
      {sheet && (
        <dl className="m-0 grid grid-cols-3 gap-2 text-center">
          <Figure label={t('party.ac')} value={sheet.armorClass} />
          <Figure label={t('party.perception')} value={sheet.passivePerception} />
          <Figure label={t('party.slots')} value={left ?? '—'} />
        </dl>
      )}
      <div className="flex flex-wrap gap-1.5">
        {due && <Badge tone="pending">{t('level.due')}</Badge>}
        {character.inspiration > 0 && (
          <Badge tone="accent">
            <Sparkle className="size-3.5 fill-primary text-primary" aria-hidden /> {t('inspiration.box')}
          </Badge>
        )}
        {concentration && (
          <Badge tone="accent">
            <Sparkles className="size-3.5 text-mark" aria-hidden /> {concentration}
          </Badge>
        )}
        {on.map((name) => (
          <Badge key={name} tone="accent">
            {name}
          </Badge>
        ))}
        {conditions.map((id) => (
          <Badge key={id} tone="pending">
            {nameOf(id, locale)}
          </Badge>
        ))}
        {character.exhaustion > 0 && <Badge tone="error">{t('party.exhaustion', { n: character.exhaustion })}</Badge>}
        {!due && character.inspiration === 0 && !concentration && on.length === 0 && conditions.length === 0 && character.exhaustion === 0 && <span className="text-sm text-muted-foreground">{t('party.none')}</span>}
      </div>
    </button>
  );
}
