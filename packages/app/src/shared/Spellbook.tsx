// What one class holds: cantrips, known spells or a spellbook, the prepared ones, and what is ready to cast.
import { useState } from 'react';
import type { Character, DerivedSheet, SpellcastingSheet, SpellPickSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { CastSpell } from './CastSpell.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import type { Send } from './Play.tsx';

const SHOWN_MATCHES = 40;

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly caster: SpellcastingSheet
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
  readonly party: readonly Party[]
  readonly combat: string | null
}

type List = 'cantrips' | 'known';

/** Spells by level, then by name. */
function useOrdered(): (ids: readonly string[]) => string[] {
  const { locale } = useI18n();
  const { nameOf, spell } = useContent();
  return (ids) => ids.toSorted((a, b) => (spell(a)?.level ?? 0) - (spell(b)?.level ?? 0) || nameOf(a, locale).localeCompare(nameOf(b, locale), locale));
}

function useLabel(): (id: string) => string {
  const { t, locale } = useI18n();
  const { nameOf, spell } = useContent();
  return (id) => {
    const level = spell(id)?.level;
    return level === undefined ? nameOf(id, locale) : `${nameOf(id, locale)} · ${level === 0 ? t('spells.cantrip') : t('spells.level', { level: String(level) })}`;
  };
}

/** The pool narrowed by what was typed, in order, at most a screenful. */
function useMatches(pool: readonly string[], query: string): string[] {
  const { locale } = useI18n();
  const { nameOf } = useContent();
  const ordered = useOrdered();
  const words = query.trim().toLocaleLowerCase(locale);
  return ordered(pool.filter((id) => words === '' || nameOf(id, locale).toLocaleLowerCase(locale).includes(words))).slice(0, SHOWN_MATCHES);
}

export function ClassSpells({ character, sheet, caster, send, disabled, party, combat }: Props) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const ordered = useOrdered();
  const label = useLabel();
  const [casting, setCasting] = useState<string | null>(null);
  const ready = ordered(caster.ready);
  return (
    <>
      {caster.cantrips && <SpellList title={t('spells.cantrips')} pick={caster.cantrips} list="cantrips" character={character} caster={caster} send={send} disabled={disabled} />}
      {caster.known && (
        <SpellList title={t(caster.preparation === 'spellbook' ? 'spells.book' : 'spells.known')} pick={caster.known} list="known" character={character} caster={caster} send={send} disabled={disabled} />
      )}
      {caster.prepared && <Prepared key={caster.prepared.chosen.join('|')} character={character} caster={caster} pick={caster.prepared} send={send} disabled={disabled} />}
      <h5>{t('spells.ready')}</h5>
      {ready.length === 0 ? (
        <p className="muted small">{t('spells.none')}</p>
      ) : (
        <ul className="list">
          {ready.map((id) => (
            <li key={id}>
              <span>{label(id)}</span>
              {send && (
                <button className="secondary" disabled={disabled} aria-label={`${t('cast.button')} ${nameOf(id, locale)}`} onClick={() => setCasting(casting === id ? null : id)}>
                  {t('cast.button')}
                </button>
              )}
              {send && casting === id && <CastSpell character={character} sheet={sheet} spell={id} caster={caster.class} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The spells a feature casts without a slot, outside any class. */
export function FeatureSpells({ character, sheet, send, disabled, party, combat }: Omit<Props, 'caster'>) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const [casting, setCasting] = useState<string | null>(null);
  const spells = [...new Set(sheet.resources.flatMap((r) => (r.spell === undefined ? [] : [r.spell])))];
  if (spells.length === 0 || !send) return null;
  return (
    <>
      <h4>{t('spells.fromFeature')}</h4>
      <ul className="list">
        {spells.map((id) => (
          <li key={id}>
            <span>{nameOf(id, locale)}</span>
            <button className="secondary" disabled={disabled} onClick={() => setCasting(casting === id ? null : id)}>
              {t('cast.button')}
            </button>
            {casting === id && <CastSpell character={character} sheet={sheet} spell={id} caster={null} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function Count({ pick }: { readonly pick: SpellPickSheet }) {
  const { t } = useI18n();
  return <span className={pick.chosen.length > pick.allowed ? 'muted small warn' : 'muted small'}>{t('spells.count', { chosen: String(pick.chosen.length), allowed: String(pick.allowed) })}</span>;
}

function SpellList({ title, pick, list, character, caster, send, disabled }: {
  readonly title: string
  readonly pick: SpellPickSheet
  readonly list: List
  readonly character: Character
  readonly caster: SpellcastingSheet
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t } = useI18n();
  const ordered = useOrdered();
  const label = useLabel();
  const chosen = ordered(pick.chosen);
  const learnable = pick.pool.filter((id) => !pick.chosen.includes(id));
  return (
    <>
      <h5>
        {title} <Count pick={pick} />
      </h5>
      {chosen.length === 0 ? (
        <p className="muted small">{t('spells.none')}</p>
      ) : (
        <ul className="list">
          {chosen.map((id) => (
            <li key={id}>
              <span>{label(id)}</span>
              {send && (
                <button className="secondary" disabled={disabled} onClick={() => send('forgetSpell', { character: character.id, class: caster.class, spell: id, list })}>
                  {t('spells.forget')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {send && <SpellPicker pool={learnable} disabled={disabled} onPick={(spell) => send('learnSpell', { character: character.id, class: caster.class, spell, list })} />}
    </>
  );
}

/** Finds one spell of a pool by typing part of its name, then learns it. */
function SpellPicker({ pool, onPick, disabled }: { readonly pool: readonly string[], readonly onPick: (id: string) => void, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  const label = useLabel();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState('');
  const matches = useMatches(pool, query);
  const shown = matches.includes(chosen) ? chosen : (matches[0] ?? '');
  return (
    <div className="row">
      <input type="search" value={query} placeholder={t('spells.search')} aria-label={t('spells.search')} onChange={(e) => setQuery(e.target.value)} />
      {matches.length === 0 ? (
        <span className="muted small">{t('spells.noMatch')}</span>
      ) : (
        <select value={shown} aria-label={t('spells.learn')} onChange={(e) => setChosen(e.target.value)}>
          {matches.map((id) => (
            <option key={id} value={id}>
              {label(id)}
            </option>
          ))}
        </select>
      )}
      <button disabled={disabled || shown === ''} onClick={() => onPick(shown)}>
        {t('spells.learn')}
      </button>
    </div>
  );
}

/** The prepared spells, and, with `send`, one day's preparation as a single command. */
function Prepared({ character, caster, pick, send, disabled }: {
  readonly character: Character
  readonly caster: SpellcastingSheet
  readonly pick: SpellPickSheet
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const ordered = useOrdered();
  const label = useLabel();
  const [draft, setDraft] = useState<readonly string[]>(pick.chosen);
  const [query, setQuery] = useState('');
  const matches = useMatches(pick.pool, query);
  const shownIds = ordered([...new Set([...draft, ...matches])]);
  const add = draft.filter((id) => !pick.chosen.includes(id));
  const remove = pick.chosen.filter((id) => !draft.includes(id));
  const apply = (): void => send?.('prepareSpells', { character: character.id, class: caster.class, add, remove });
  return (
    <>
      <h5>
        {t('spells.prepared')} <Count pick={pick} />
      </h5>
      {pick.chosen.length === 0 && caster.alwaysPrepared.length === 0 ? (
        <p className="muted small">{t('spells.none')}</p>
      ) : (
        <ul className="list">
          {ordered(pick.chosen).map((id) => (
            <li key={id}>{label(id)}</li>
          ))}
          {ordered(caster.alwaysPrepared).map((id) => (
            <li key={id}>
              {label(id)} <span className="badge accepted">{t('spells.always')}</span>
            </li>
          ))}
        </ul>
      )}
      {send && (
        <details className="help">
          <summary>{t('spells.prepare')}</summary>
          <input type="search" value={query} placeholder={t('spells.search')} aria-label={t('spells.search')} onChange={(e) => setQuery(e.target.value)} />
          <div className="stack">
            {shownIds.map((id) => (
              <label key={id} className="check-label">
                <input type="checkbox" checked={draft.includes(id)} onChange={() => setDraft(draft.includes(id) ? draft.filter((x) => x !== id) : [...draft, id])} />
                {nameOf(id, locale)}
              </label>
            ))}
          </div>
          <p className={draft.length > pick.allowed ? 'warn small' : 'muted small'}>{draft.length > pick.allowed ? t('spells.overLimit') : t('spells.count', { chosen: String(draft.length), allowed: String(pick.allowed) })}</p>
          <button disabled={disabled || add.length + remove.length === 0} onClick={apply}>
            {t('common.save')}
          </button>
        </details>
      )}
    </>
  );
}
