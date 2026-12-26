// The history as the DM and the players read it: by round and turn, for everyone or for one character.
import { useState, type ReactNode } from 'react';
import type { Arms, HistoryEntry } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { FIELD } from '../ui/field.ts';
import { PageHeader, Panel } from '../ui/kit.tsx';
import { Mark } from '../ui/mark.tsx';
import { byTurn, concerns, type TurnGroup } from './history-turns.ts';

export interface HistoryCharacter {
  readonly id: string
  readonly name: string
  readonly arms?: Arms | undefined
}

/** The day too, for what did not happen today. */
export function timeText(time: number, locale: string): string {
  const at = new Date(time);
  const today = at.toDateString() === new Date().toDateString();
  return today ? at.toLocaleTimeString(locale) : at.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

export function HistoryRounds({ title, entries, characters, row, empty }: {
  readonly title: string
  /** Oldest first. */
  readonly entries: readonly HistoryEntry[]
  readonly characters: readonly HistoryCharacter[]
  /** One line, as an item of a list. */
  readonly row: (entry: HistoryEntry) => ReactNode
  readonly empty: ReactNode
}) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState('');
  const one = characters.find((c) => c.id === chosen);
  const rounds = byTurn(one ? entries.filter((e) => concerns(e, one.id)) : entries);
  const fought = rounds.some((r) => r.round !== null);
  const heading = (round: number | null): string => (round === null ? t('history.outside') : round === 0 ? t('fight.initiative') : t('fight.round', { n: round }));
  return (
    <>
      <PageHeader
        title={title}
        action={
          characters.length > 1 && entries.length > 0 && (
            <select className={FIELD} aria-label={t('history.whose')} value={one?.id ?? ''} onChange={(e) => setChosen(e.target.value)}>
              <option value="">{t('history.everyone')}</option>
              {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )
        }
      />
      {entries.length === 0 ? empty : rounds.length === 0 && <p className="m-0 text-muted-foreground">{one ? t('history.noneOf', { name: one.name }) : t('dm.history.empty')}</p>}
      {rounds.map(({ round, turns }) => {
        const first = turns[0]?.entries[0];
        return (
          <section key={first && `${first.at.epoch}:${first.at.seq}`} className="history flex flex-col gap-2">
            {fought && <h3 className="m-0 font-serif text-xl font-semibold">{heading(round)}</h3>}
            <Panel className="overflow-hidden">
              {turns.map((turn) => (
                <div key={turn.entries[0]?.at.seq} className="border-b border-border last:border-b-0">
                  {round !== null && round > 0 && <Whose of={turn.of} characters={characters} />}
                  <Lines entries={turn.entries} row={row} />
                </div>
              ))}
            </Panel>
          </section>
        );
      })}
    </>
  );
}

const isInitiative = (e: HistoryEntry): boolean => e.type === 'setInitiative' && e.status === 'accepted';

/** The rolls that make the order are one line, which opens on each. */
function Lines({ entries, row }: { readonly entries: readonly HistoryEntry[], readonly row: (entry: HistoryEntry) => ReactNode }) {
  const { t } = useI18n();
  const rolls = entries.filter(isInitiative);
  if (rolls.length < 2) return <ul className="m-0 list-none p-0">{entries.map(row)}</ul>;
  return (
    <>
      <ul className="m-0 list-none p-0">{entries.filter((e) => !isInitiative(e)).map(row)}</ul>
      <details className="border-t border-border first:border-t-0">
        <summary className="min-h-11 cursor-pointer px-4 py-2.5 font-medium">
          {t('fight.initiative')} <span className="text-sm font-normal text-muted-foreground">{t('history.rolls', { n: rolls.length })}</span>
        </summary>
        <ul className="m-0 list-none border-t border-border p-0">{rolls.map(row)}</ul>
      </details>
    </>
  );
}

function Whose({ of, characters }: { readonly of: TurnGroup['of'], readonly characters: readonly HistoryCharacter[] }) {
  const { t } = useI18n();
  const character = characters.find((c) => c.id === of?.character);
  const name = character?.name ?? of?.name;
  return (
    <h4 className="m-0 flex min-h-10 items-center gap-2 border-b border-border bg-sunken px-4 font-semibold">
      {character?.arms && <Mark arms={character.arms} className="size-5" />}
      {name === undefined ? t('history.turnHidden') : t('history.turnOf', { name })}
    </h4>
  );
}
