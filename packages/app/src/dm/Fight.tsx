// The DM's fight: starting it, adding to it, and the order.
import { useState } from 'react';
import type { Combat, DmView } from '@twentide/core';
import { combatantId, combatId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn, PageHeader, Panel, PanelHeader } from '../ui/kit.tsx';
import { CombatPanel, type Fight, type Fighter } from '../shared/Combat.tsx';
import { useContent } from '../shared/content-context.ts';
import { EntryPicker } from '../shared/EntryPicker.tsx';
import type { Run } from './desk.ts';

const MAX_INITIATIVE = 99;
const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground';
const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';
const CHECK = 'm-0 flex min-h-11 flex-row items-center gap-2 text-base text-foreground';

/** The DM's fight in the shape the panel shows. */
function fightOf(view: DmView, combat: Combat): Fight {
  const fighters = combat.order.flatMap((id): Fighter[] => {
    const c = combat.combatants[id];
    if (!c) return [];
    if (c.kind === 'character') return [{ id, name: view.state.characters[c.character]?.name ?? '?', arms: view.state.characters[c.character]?.arms, initiative: c.initiative, character: c.character, mine: true }];
    return [{ id, name: c.name, initiative: c.initiative, character: null, reveal: c.reveal, mine: true }];
  });
  return { id: combat.id, round: combat.round, turn: combat.turn, fighters };
}

function StartFight({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const { t } = useI18n();
  const characters = Object.values(view.state.characters).filter((c) => !c.archived);
  const [picked, setPicked] = useState<readonly string[]>(() => characters.map((c) => c.id));
  const toggle = (id: string, on: boolean): void => setPicked(on ? [...picked, id] : picked.filter((x) => x !== id));
  const start = (): void =>
    void run('startCombat', {
      combat: combatId(),
      combatants: characters.filter((c) => picked.includes(c.id)).map((c) => ({ kind: 'character', id: combatantId(), character: c.id })),
    });
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('fight.title')} sub={t('fight.none')} />
      <Panel className="flex max-w-lg flex-col gap-3 p-4">
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 p-0 font-serif text-lg font-semibold text-foreground">{t('fight.who')}</legend>
          {characters.map((c) => (
            <label key={c.id} className={CHECK}>
              <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={picked.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
              {c.name}
            </label>
          ))}
        </fieldset>
        <Btn variant="primary" className="self-start" onClick={start}>
          {t('fight.start')}
        </Btn>
      </Panel>
    </div>
  );
}

function AddFighter({ view, combat, run }: { readonly view: DmView, readonly combat: Combat, readonly run: Run }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const fighting = new Set(Object.values(combat.combatants).flatMap((c) => (c.kind === 'character' ? [c.character] : [])));
  const outside = Object.values(view.state.characters).filter((c) => !c.archived && !fighting.has(c.id));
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
    <Panel>
      <PanelHeader title={t('fight.add')} />
      <div className="flex flex-col gap-4 p-4">
        {outside.length > 0 && (
          <div className="flex gap-2">
            <select className={`${FIELD} flex-1`} value={character} onChange={(e) => setCharacter(e.target.value)} aria-label={t('fight.character')}>
              <option value="">{t('fight.character')}</option>
              {outside.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Btn
              variant="outline"
              disabled={character === ''}
              onClick={() => {
                void run('addCombatant', { combat: combat.id, combatant: { kind: 'character', id: combatantId(), character }, initiative: null });
                setCharacter('');
              }}
            >
              {t('fight.addCharacter')}
            </Btn>
          </div>
        )}
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            addMonster();
          }}
        >
          <label className={LABEL}>
            {t('fight.monsterName')}
            <input className={FIELD} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={fromBook && entry ? nameOf(entry, locale) : ''} />
          </label>
          <label className={CHECK}>
            <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={fromBook} onChange={(e) => setFromBook(e.target.checked)} />
            {t('fight.fromBook')}
          </label>
          {fromBook && <EntryPicker kinds={['monster']} value={entry} onChange={setEntry} />}
          <label className={LABEL}>
            {t('fight.initiative')}
            <input className={`${FIELD} w-28 tabular-nums`} type="number" min={-MAX_INITIATIVE} max={MAX_INITIATIVE} value={initiative} onChange={(e) => setInitiative(e.target.value)} />
          </label>
          <label className={CHECK}>
            <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            {t('fight.hiddenHint')}
          </label>
          <Btn type="submit" variant="outline" className="self-start" disabled={monsterName === '' || value === undefined}>
            {t('fight.addMonster')}
          </Btn>
        </form>
      </div>
    </Panel>
  );
}

export function FightTab({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const combat = view.state.combat;
  if (!combat) return <StartFight view={view} run={run} />;
  const send = (type: string, args: Record<string, unknown>): void => void run(type, args);
  return (
    <section className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <CombatPanel fight={fightOf(view, combat)} isDm send={send} onMove={(combatant, before) => run('moveCombatant', { combat: combat.id, combatant, before })} />
      <AddFighter key={combat.id} view={view} combat={combat} run={run} />
    </section>
  );
}
