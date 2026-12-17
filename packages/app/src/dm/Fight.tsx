// The DM's fight: starting it, adding to it, and the order.
import { useState } from 'react';
import type { Combat, DmView } from '@twentide/core';
import { combatantId, combatId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { CombatPanel, type Fight, type Fighter } from '../shared/Combat.tsx';
import { useContent } from '../shared/content-context.ts';
import { EntryPicker } from '../shared/EntryPicker.tsx';
import type { Run } from './desk.ts';

const MAX_INITIATIVE = 99;

/** The DM's fight in the shape the panel shows. */
function fightOf(view: DmView, combat: Combat): Fight {
  const fighters = combat.order.flatMap((id): Fighter[] => {
    const c = combat.combatants[id];
    if (!c) return [];
    if (c.kind === 'character') return [{ id, name: view.state.characters[c.character]?.name ?? '?', initiative: c.initiative, character: c.character, mine: true }];
    return [{ id, name: c.name, initiative: c.initiative, character: null, reveal: c.reveal, mine: true }];
  });
  return { id: combat.id, round: combat.round, turn: combat.turn, fighters };
}

function StartFight({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const { t } = useI18n();
  const characters = Object.values(view.state.characters);
  const [picked, setPicked] = useState<readonly string[]>(() => characters.filter((c) => c.owner !== null).map((c) => c.id));
  const toggle = (id: string, on: boolean): void => setPicked(on ? [...picked, id] : picked.filter((x) => x !== id));
  const start = (): void =>
    void run('startCombat', {
      combat: combatId(),
      combatants: characters.filter((c) => picked.includes(c.id)).map((c) => ({ kind: 'character', id: combatantId(), character: c.id })),
    });
  return (
    <div className="card">
      <h2>{t('fight.title')}</h2>
      <p className="muted">{t('fight.none')}</p>
      <fieldset>
        <legend>{t('fight.who')}</legend>
        {characters.map((c) => (
          <label key={c.id} className="check-label">
            <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
            {c.name}
          </label>
        ))}
      </fieldset>
      <button type="button" onClick={start}>
        {t('fight.start')}
      </button>
    </div>
  );
}

function AddFighter({ view, combat, run }: { readonly view: DmView, readonly combat: Combat, readonly run: Run }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const fighting = new Set(Object.values(combat.combatants).flatMap((c) => (c.kind === 'character' ? [c.character] : [])));
  const outside = Object.values(view.state.characters).filter((c) => !fighting.has(c.id));
  const [character, setCharacter] = useState('');
  const [name, setName] = useState('');
  const [fromBook, setFromBook] = useState(false);
  const [entry, setEntry] = useState('');
  const [initiative, setInitiative] = useState('');
  const [hidden, setHidden] = useState(false);
  const typed = Number(initiative);
  const value = initiative.trim() === '' ? null : Number.isInteger(typed) && Math.abs(typed) <= MAX_INITIATIVE ? typed : undefined;
  const monsterName = name.trim() || (fromBook && entry ? nameOf(entry, locale) : '');

  const addMonster = (): void => {
    void run('addCombatant', {
      combat: combat.id,
      combatant: { kind: 'monster', id: combatantId(), name: monsterName, monster: fromBook && entry ? entry : null, reveal: hidden ? 'hidden' : 'name' },
      initiative: value ?? null,
    });
    setName('');
    setInitiative('');
  };

  return (
    <div className="card">
      <h3>{t('fight.add')}</h3>
      {outside.length > 0 && (
        <div className="row">
          <select value={character} onChange={(e) => setCharacter(e.target.value)} aria-label={t('fight.character')}>
            <option value="">{t('fight.character')}</option>
            {outside.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="secondary"
            disabled={character === ''}
            onClick={() => {
              void run('addCombatant', { combat: combat.id, combatant: { kind: 'character', id: combatantId(), character }, initiative: null });
              setCharacter('');
            }}
          >
            {t('fight.addCharacter')}
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          addMonster();
        }}
      >
        <label>
          {t('fight.monsterName')}
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={fromBook && entry ? nameOf(entry, locale) : ''} />
        </label>
        <label className="check-label">
          <input type="checkbox" checked={fromBook} onChange={(e) => setFromBook(e.target.checked)} />
          {t('fight.fromBook')}
        </label>
        {fromBook && <EntryPicker kinds={['monster']} value={entry} onChange={setEntry} />}
        <div className="row">
          <label>
            {t('fight.initiative')}
            <input type="number" min={-MAX_INITIATIVE} max={MAX_INITIATIVE} value={initiative} onChange={(e) => setInitiative(e.target.value)} />
          </label>
          <label className="check-label">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            {t('fight.hiddenHint')}
          </label>
        </div>
        <button type="submit" className="secondary" disabled={monsterName === '' || value === undefined}>
          {t('fight.addMonster')}
        </button>
      </form>
    </div>
  );
}

export function FightTab({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const combat = view.state.combat;
  if (!combat) return <StartFight view={view} run={run} />;
  const send = (type: string, args: Record<string, unknown>): void => void run(type, args);
  return (
    <section className="fight-layout">
      <CombatPanel fight={fightOf(view, combat)} isDm send={send} />
      <AddFighter key={combat.id} view={view} combat={combat} run={run} />
    </section>
  );
}
