// What one class holds: cantrips, known spells or a spellbook, the prepared ones, and what is ready to cast.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Character, DerivedSheet, GrantedSpellSheet, SpellcastingSheet, SpellPickSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Fold } from '../ui/Fold.tsx';
import { Badge, Btn, Overlay, Segmented } from '../ui/kit.tsx';
import { CastSpell } from './CastSpell.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import { LevelMark } from './LevelMark.tsx';
import type { Send } from './Play.tsx';
import { signed, SpellsTab } from './SheetParts.tsx';
import { givenSpells } from './spell-sources.ts';
import { SpellName } from './SpellName.tsx';
import { FIELD } from '../ui/field.ts';

const SHOWN_MATCHES = 40;
const HEADING = 'm-0 mt-6 mb-2 flex items-baseline gap-2 font-serif text-lg font-semibold';
const LIST = 'list m-0 flex list-none flex-col gap-2 p-0';
const ROW = 'flex flex-wrap items-center gap-3 rounded-md border border-border py-2 pr-2 pl-3';
const NONE = 'm-0 text-sm text-muted-foreground';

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
type View = 'ready' | 'manage';

/** The spells of a sheet: casting apart from learning and preparing. */
export function SpellsSection({ force, ...props }: Omit<Props, 'caster'> & { readonly force?: Send | undefined }) {
  const { t } = useI18n();
  const { character, sheet } = props;
  const casters = sheet.spellcasting.length > 0;
  // Someone with nothing to cast yet starts where spells are chosen.
  const [view, setView] = useState<View>(() => (casters && sheet.spellcasting.every((c) => c.ready.length === 0) ? 'manage' : 'ready'));
  const ready = !casters || view === 'ready';
  return (
    <>
      {casters && (
        <Segmented
          className="mb-4 flex w-full [&>button]:flex-1"
          label={t('spells.view')}
          value={view}
          onChange={setView}
          options={[{ id: 'ready', label: t('spells.viewReady') }, { id: 'manage', label: t('spells.viewManage') }]}
        />
      )}
      <SpellsTab character={character} sheet={sheet} force={force} after={(caster) => <ClassSpells {...props} caster={caster} view={view} />} />
      {ready && <GivenSpells {...props} />}
    </>
  );
}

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

function ClassSpells({ character, sheet, caster, send, disabled, party, combat, view }: Props & { readonly view: View }) {
  const { t } = useI18n();
  const [casting, setCasting] = useState<string | null>(null);
  const { cantrips, known, prepared } = caster;
  if (view === 'ready') {
    return (
      <>
        <Ready character={character} sheet={sheet} caster={caster} casting={casting} onCast={send && ((id) => setCasting(casting === id ? null : id))} disabled={disabled} />
        {send && casting !== null && <CastSpell character={character} sheet={sheet} spell={casting} caster={caster.class} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />}
      </>
    );
  }
  return (
    <>
      {cantrips && (
        <Fold title={t('spells.cantrips')} aside={<Count pick={cantrips} />} startOpen={cantrips.chosen.length === 0}>
          <SpellList pick={cantrips} list="cantrips" character={character} caster={caster} send={send} disabled={disabled} />
        </Fold>
      )}
      {known && (
        <Fold title={t(caster.preparation === 'spellbook' ? 'spells.book' : 'spells.known')} aside={<Count pick={known} />} startOpen={known.chosen.length === 0}>
          <SpellList pick={known} list="known" character={character} caster={caster} send={send} disabled={disabled} />
        </Fold>
      )}
      {prepared && send && (
        <Fold title={t('spells.preparation')} aside={<Count pick={prepared} />}>
          <Prepared key={prepared.chosen.join('|')} character={character} caster={caster} pick={prepared} send={send} disabled={disabled} />
        </Fold>
      )}
    </>
  );
}

/** What can be cast now, by level and then by name. */
function Ready({ character, sheet, caster, casting, onCast, disabled }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly caster: SpellcastingSheet
  readonly casting: string | null
  readonly onCast?: ((id: string) => void) | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf, spell } = useContent();
  const ready = useOrdered()(caster.ready);
  if (ready.length === 0) return <p className={NONE}>{t('spells.none')}</p>;
  return (
    <ul className="list m-0 mb-3 flex list-none flex-col gap-2 p-0" aria-label={t('spells.ready')}>
      {ready.map((id) => (
        <li key={id} className={cn(ROW, 'py-1')}>
          <LevelMark level={spell(id)?.level ?? 0} />
          <span className="min-h-9 flex-1 content-center">
            <SpellName character={character} sheet={sheet} spell={id} /> {caster.alwaysPrepared.includes(id) && <Badge tone="accent">{t('spells.always')}</Badge>}
          </span>
          {onCast && (
            <Btn size="sm" variant="accent" disabled={disabled} aria-expanded={casting === id} aria-label={`${t('cast.button')} ${nameOf(id, locale)}`} onClick={() => onCast(id)}>
              {t('cast.button')}
            </Btn>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The spells that species, feats and features give, or cast without a slot, and that no class has ready. */
function GivenSpells({ character, sheet, send, disabled, party, combat }: Omit<Props, 'caster'>) {
  const { t, locale } = useI18n();
  const { nameOf, spell } = useContent();
  const ordered = useOrdered();
  const [casting, setCasting] = useState<string | null>(null);
  const given = new Map(givenSpells(sheet).map((g) => [g.spell, g.casting]));
  if (given.size === 0) return null;
  const numbersText = (numbers: GrantedSpellSheet['casting']): string | null =>
    numbers && t('spells.grantedNumbers', { dc: numbers.saveDc, attack: signed(numbers.attackBonus), ability: t(`ability.${numbers.ability}` as MessageKey) });
  const texts = new Set([...given.values()].flatMap((numbers) => numbersText(numbers) ?? []));
  // The same numbers for all are said once.
  const shared = texts.size === 1 ? [...texts][0] : undefined;
  return (
    <>
      <h4 className={HEADING}>{t('spells.granted')}</h4>
      {shared !== undefined && <p className={cn(NONE, '-mt-1 mb-2 tabular-nums')}>{shared}</p>}
      <ul className={LIST} aria-label={t('spells.granted')}>
        {ordered([...given.keys()]).map((id) => {
          const numbers = shared === undefined ? numbersText(given.get(id) ?? null) : null;
          return (
            <li key={id} className={ROW}>
              <LevelMark level={spell(id)?.level ?? 0} />
              <span className="min-w-0 flex-1">
                <SpellName character={character} sheet={sheet} spell={id} />
                {numbers !== null && <span className="block text-sm text-muted-foreground tabular-nums">{numbers}</span>}
              </span>
              {send && (
                <Btn size="sm" variant="accent" disabled={disabled} aria-expanded={casting === id} aria-label={`${t('cast.button')} ${nameOf(id, locale)}`} onClick={() => setCasting(casting === id ? null : id)}>
                  {t('cast.button')}
                </Btn>
              )}
              {send && casting === id && <CastSpell character={character} sheet={sheet} spell={id} caster={null} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Count({ pick }: { readonly pick: SpellPickSheet }) {
  const { t } = useI18n();
  return <Badge tone={pick.chosen.length > pick.allowed ? 'error' : 'neutral'}>{t('spells.count', { chosen: String(pick.chosen.length), allowed: String(pick.allowed) })}</Badge>;
}

function SpellList({ pick, list, character, caster, send, disabled }: {
  readonly pick: SpellPickSheet
  readonly list: List
  readonly character: Character
  readonly caster: SpellcastingSheet
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf, spell } = useContent();
  const ordered = useOrdered();
  const [learning, setLearning] = useState(false);
  const chosen = ordered(pick.chosen);
  const learnable = pick.pool.filter((id) => !pick.chosen.includes(id) && !pick.held.includes(id));
  return (
    <>
      {chosen.length === 0 ? (
        <p className={NONE}>{t('spells.none')}</p>
      ) : (
        <ul className={LIST}>
          {chosen.map((id) => (
            <li key={id} className={ROW}>
              <LevelMark level={spell(id)?.level ?? 0} />
              <span className="flex-1">{nameOf(id, locale)}</span>
              {send && (
                <Btn size="sm" variant="outline" disabled={disabled} onClick={() => send('forgetSpell', { character: character.id, class: caster.class, spell: id, list })}>
                  {t('spells.forget')}
                </Btn>
              )}
            </li>
          ))}
        </ul>
      )}
      {send && (
        <>
          <Btn size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={() => setLearning(true)}>
            <Plus className="size-4" aria-hidden /> {t('spells.learnTitle')}
          </Btn>
          <Overlay open={learning} onClose={() => setLearning(false)} title={t('spells.learnTitle')}>
            <SpellPicker
              pool={learnable}
              held={pick.held}
              disabled={disabled}
              onPick={(picked) => {
                send('learnSpell', { character: character.id, class: caster.class, spell: picked, list });
                setLearning(false);
              }}
            />
          </Overlay>
        </>
      )}
    </>
  );
}

/** Finds one spell of a pool by typing part of its name, then learns it. */
function SpellPicker({ pool, held, onPick, disabled }: { readonly pool: readonly string[], readonly held: readonly string[], readonly onPick: (id: string) => void, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  const label = useLabel();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState('');
  const matches = useMatches(pool, query);
  const shown = matches.includes(chosen) ? chosen : (matches[0] ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" className={`${FIELD} w-full`} value={query} placeholder={t('spells.search')} aria-label={t('spells.search')} onChange={(e) => setQuery(e.target.value)} />
      {matches.length === 0 ? (
        <span className={NONE}>{t('spells.noMatch')}</span>
      ) : (
        <select className={`${FIELD} min-w-0 flex-1`} value={shown} aria-label={t('spells.learn')} onChange={(e) => setChosen(e.target.value)}>
          {matches.map((id) => (
            <option key={id} value={id}>
              {label(id)}
            </option>
          ))}
        </select>
      )}
      <Btn variant="primary" disabled={disabled || shown === ''} onClick={() => onPick(shown)}>
        {t('spells.learn')}
      </Btn>
      <HeldNote held={held} query={query} />
    </div>
  );
}

/** Why a spell that was looked for is not offered: the character has it from somewhere else. */
function HeldNote({ held, query }: { readonly held: readonly string[], readonly query: string }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const found = useMatches(held, query);
  if (query.trim() === '' || found.length === 0) return null;
  return <p className={`${NONE} w-full`} role="status">{t('spells.held', { names: found.map((id) => nameOf(id, locale)).join(', ') })}</p>;
}

/** One day's preparation, sent as a single command. */
function Prepared({ character, caster, pick, send, disabled }: {
  readonly character: Character
  readonly caster: SpellcastingSheet
  readonly pick: SpellPickSheet
  readonly send: Send
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const ordered = useOrdered();
  const [draft, setDraft] = useState<readonly string[]>(pick.chosen);
  const [query, setQuery] = useState('');
  const matches = useMatches(pick.pool.filter((id) => !pick.held.includes(id)), query);
  const shownIds = ordered([...new Set([...draft, ...matches])]);
  const add = draft.filter((id) => !pick.chosen.includes(id));
  const remove = pick.chosen.filter((id) => !draft.includes(id));
  const apply = (): void => send('prepareSpells', { character: character.id, class: caster.class, add, remove });
  return (
    <>
      <input type="search" className={`${FIELD} w-full`} value={query} placeholder={t('spells.search')} aria-label={t('spells.search')} onChange={(e) => setQuery(e.target.value)} />
      <div className="my-3 flex max-h-72 flex-col gap-1 overflow-y-auto">
        {shownIds.map((id) => (
          <label key={id} className="m-0 flex min-h-9 flex-row items-center gap-2 text-base">
            <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={draft.includes(id)} onChange={() => setDraft(draft.includes(id) ? draft.filter((x) => x !== id) : [...draft, id])} />
            {nameOf(id, locale)}
          </label>
        ))}
      </div>
      <HeldNote held={pick.held} query={query} />
      <p className={draft.length > pick.allowed ? 'm-0 mb-3 text-sm text-pending' : 'm-0 mb-3 text-sm text-muted-foreground'}>{draft.length > pick.allowed ? t('spells.overLimit') : t('spells.count', { chosen: String(draft.length), allowed: String(pick.allowed) })}</p>
      <Btn variant="primary" disabled={disabled || add.length + remove.length === 0} onClick={apply}>
        {t('common.save')}
      </Btn>
    </>
  );
}
