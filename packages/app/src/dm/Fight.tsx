// The DM's fight: starting it, adding to it, and the order.
import { useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { bandOf, encounterOf, encountersOf, isNpc, type Character, type Combat, type CombatantId, type DmView, type Encounter } from '@twentide/core';
import { combatantId, combatId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, EmptyState, Overlay, PageHeader, Panel, PanelHeader } from '../ui/kit.tsx';
import { CombatPanel, type Fight, type Fighter } from '../shared/Combat.tsx';
import type { Content } from '../content.ts';
import { useContent } from '../shared/content-context.ts';
import { StatBlock } from '../shared/StatBlock.tsx';
import { lingeringOf } from '../shared/lingering.ts';
import type { AskRemoved } from '../shared/EndFight.tsx';
import { useWide } from '../ui/useWide.ts';
import { characterVitals } from '../shared/vitals.ts';
import { AddMonster } from './AddMonster.tsx';
import type { Run } from './desk.ts';
import { launchArgs } from './launch.ts';
import { PickCharacters, usePickedCharacters } from './PickCharacters.tsx';
import { MonsterEdit } from './MonsterEdit.tsx';
import { MonsterRead } from './MonsterRead.tsx';
import { NpcEdit, NpcRead, NpcTurn } from './NpcFight.tsx';
import { apart, enteringOf } from './npcs.ts';
import { NewCharacter } from './NewCharacter.tsx';
import { Targets } from './Targets.tsx';
import { FIELD } from '../ui/field.ts';


/** The order on one line for each row (40rem), a gap, and the column beside it. */
const BESIDE_REM = 61;

/** In px, at the text size chosen on this device. */
const rem = (n: number): number => n * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** The DM's fight in the shape the panel shows. */
function fightOf(view: DmView, combat: Combat, { monsterXp, monsterInitiative }: Pick<Content, 'monsterXp' | 'monsterInitiative'>): Fight {
  const fighters = combat.order.flatMap((id): Fighter[] => {
    const c = combat.combatants[id];
    if (!c) return [];
    if (c.kind === 'character') {
      const character = view.state.characters[c.character];
      return [{ id, name: character?.name ?? '?', arms: character?.arms, initiative: c.initiative, character: c.character, mine: true, ...(isNpc(character) && { npc: true, reveal: c.reveal }), ...(character && characterVitals(character, view.derived[c.character] ?? null)), concentration: character?.concentration?.spell }];
    }
    const hp = c.maxHp === null ? null : { left: Math.max(0, c.maxHp - c.damage), max: c.maxHp };
    return [{ id, name: c.name, initiative: c.initiative, character: null, reveal: c.reveal, mine: true, ac: c.ac, hp, down: hp?.left === 0, conditions: Object.keys(c.conditions), xp: c.monster === null ? null : monsterXp(c.monster), bonus: c.monster === null ? null : monsterInitiative(c.monster), ...(hp ? { band: bandOf(hp.left, hp.max) } : {}) }];
  });
  const encounter = combat.encounter === undefined ? null : encounterOf(view.state, combat.encounter);
  return { id: combat.id, name: encounter?.name, round: combat.round, turn: combat.turn, fighters, ...(combat.turn === null && { lingering: lingeringOf(view.state.characters) }) };
}

function StartFight({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const { t } = useI18n();
  const choice = usePickedCharacters(view);
  const [creating, setCreating] = useState(false);
  const start = (): void =>
    void run('startCombat', {
      combat: combatId(),
      combatants: choice.picked.map((character) => ({ kind: 'character', id: combatantId(), character })),
    });
  if (choice.party.length + choice.npcs.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('fight.title')} sub={t('fight.none')} />
        <EmptyState
          icon={<Users className="size-8" aria-hidden />}
          title={t('fight.noCharacters')}
          text={t('fight.noCharactersHint')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Btn variant="primary" onClick={() => setCreating(true)}>
                {t('dm.chars.new')}
              </Btn>
              <Btn variant="outline" onClick={start}>
                {t('fight.startMonsters')}
              </Btn>
            </div>
          }
        />
        <Overlay open={creating} onClose={() => setCreating(false)} title={t('dm.chars.new')}>
          <NewCharacter state={view.state} run={run} onCreated={() => {}} onClose={() => setCreating(false)} />
        </Overlay>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('fight.title')} sub={t('fight.none')} />
      <Panel className="flex max-w-lg flex-col gap-3 p-4">
        <PickCharacters {...choice} />
        <Btn variant="primary" className="self-start" onClick={start}>
          {t('fight.start')}
        </Btn>
      </Panel>
      <Prepared view={view} run={run} picked={choice.picked} />
    </div>
  );
}

function AddFighter({ view, combat, run }: { readonly view: DmView, readonly combat: Combat, readonly run: Run }) {
  const { t } = useI18n();
  const fighting = new Set(Object.values(combat.combatants).flatMap((c) => (c.kind === 'character' ? [c.character] : [])));
  const outside = Object.values(view.state.characters).filter((c) => !c.archived && !fighting.has(c.id));
  const { party, npcs } = apart(outside);
  const option = (c: Character) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  );
  const [character, setCharacter] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> {t('fight.add')}
      </Btn>
      <Overlay open={open} onClose={() => setOpen(false)} title={t('fight.add')}>
        <div className="flex flex-col gap-4">
          {outside.length > 0 && (
            <div className="flex gap-2">
              <select className={`${FIELD} flex-1`} value={character} onChange={(e) => setCharacter(e.target.value)} aria-label={t('fight.character')}>
                <option value="">{t('fight.character')}</option>
                {party.map(option)}
                {npcs.length > 0 && <optgroup label={t('dm.chars.npcs')}>{npcs.map(option)}</optgroup>}
              </select>
              <Btn
                variant="outline"
                disabled={character === ''}
                onClick={() => {
                  void run('addCombatant', { combat: combat.id, combatant: { kind: 'character', id: combatantId(), character }, initiative: null }).then((done) => done && setOpen(false));
                  setCharacter('');
                }}
              >
                {t('fight.addCharacter')}
              </Btn>
            </div>
          )}
          <AddMonster view={view} combat={combat} run={run} onAdded={() => setOpen(false)} />
        </div>
      </Overlay>
    </>
  );
}

/** What the monster whose turn it is can do, beside the order: it is read at every turn of its. */
function MonsterTurn({ combat, onRead }: { readonly combat: Combat, readonly onRead: (id: CombatantId) => void }) {
  const { t } = useI18n();
  const { entry } = useContent();
  const id = combat.turn;
  const monster = id === null ? undefined : combat.combatants[id];
  if (id === null || monster?.kind !== 'monster' || monster.monster === null || entry(monster.monster)?.kind !== 'monster') return null;
  return (
    <Panel className="monster-turn">
      <PanelHeader
        title={monster.name}
        action={
          <Btn size="sm" variant="outline" onClick={() => onRead(id)}>
            {t('fight.wholeBlock')}
          </Btn>
        }
      />
      <div className="p-4 text-sm">
        <StatBlock id={monster.monster} brief />
      </div>
    </Panel>
  );
}

/** The encounters prepared and not fought yet, to begin one from here. */
function Prepared({ view, run, picked }: { readonly view: DmView, readonly run: Run, readonly picked: readonly string[] }) {
  const { t } = useI18n();
  const ready = encountersOf(view.state).filter((e) => !e.concluded);
  const { characters } = view.state;
  const namesOf = (e: Encounter): string => [...e.monsters.map((m) => (m.count > 1 ? `${m.count} × ${m.name}` : m.name)), ...enteringOf(characters, e).ready.map((c) => c.name)].join(', ');
  if (ready.length === 0) return null;
  return (
    <Panel className="flex max-w-lg flex-col gap-2 p-4">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('fight.prepared')}</h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {ready.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
            <span className="min-w-0">
              <span className="block font-medium wrap-break-word">{e.name}</span>
              <span className="block text-sm text-muted-foreground">{namesOf(e) || t('enc.noMonsters')}</span>
              {enteringOf(characters, e).out.length > 0 && <span className="block text-sm text-pending">{t('enc.staysOut', { names: enteringOf(characters, e).out.join(', ') })}</span>}
            </span>
            <Btn variant="outline" aria-label={`${t('enc.launch')} ${e.name}`} disabled={picked.length + e.monsters.length + enteringOf(characters, e).ready.length === 0} onClick={() => void run('startCombat', launchArgs(e, picked, characters))}>
              {t('enc.launch')}
            </Btn>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function FightTab({ view, run, removed }: { readonly view: DmView, readonly run: Run, readonly removed: AskRemoved }) {
  const combat = view.state.combat;
  if (!combat) return <StartFight view={view} run={run} />;
  const send = (type: string, args: Record<string, unknown>): void => void run(type, args);
  return <Running view={view} combat={combat} run={run} send={send} removed={removed} />;
}

function Running({ view, combat, run, send, removed }: { readonly view: DmView, readonly combat: Combat, readonly run: Run, readonly send: (type: string, args: Record<string, unknown>) => void, readonly removed: AskRemoved }) {
  const content = useContent();
  const [root, beside] = useWide<HTMLElement>(rem(BESIDE_REM));
  const [picked, setPicked] = useState<ReadonlySet<CombatantId>>(new Set());
  const pick = (id: CombatantId, on: boolean): void => setPicked((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  const [reading, setReading] = useState<CombatantId | null>(null);
  const targets = <Targets key={`targets-${combat.id}`} view={view} combat={combat} picked={picked} run={run} beside={beside} onDone={() => setPicked(new Set())} />;
  return (
    <section ref={root} className={cn('grid items-start gap-4', beside && 'grid-cols-[minmax(0,1fr)_20rem]')}>
      <div className="flex min-w-0 flex-col gap-4">
        <CombatPanel fight={fightOf(view, combat, content)} isDm removed={view.state.campaign.settings.advancement === 'experience' ? removed : undefined} send={send} picked={picked} onPick={pick} onPickAll={(ids) => setPicked(new Set(ids))} onRead={setReading} rowTools={(f) => (f.character === null ? <MonsterEdit combat={combat} id={f.id} run={run} /> : f.npc ? <NpcEdit view={view} combat={combat} id={f.id} run={run} /> : null)} onMove={(combatant, before) => run('moveCombatant', { combat: combat.id, combatant, before })} />
        {!beside && targets}
        <MonsterRead combat={combat} id={reading} onClose={() => setReading(null)} />
        <NpcRead view={view} combat={combat} id={reading} run={run} onClose={() => setReading(null)} />
      </div>
      {/* With many rows the order is longer than the screen: the amounts stay in sight while some are picked. */}
      <div className={cn('flex min-w-0 flex-col gap-4', beside && picked.size > 0 && 'sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto')}>
        {beside && targets}
        {beside && picked.size === 0 && <MonsterTurn key={combat.turn} combat={combat} onRead={setReading} />}
        {beside && picked.size === 0 && <NpcTurn key={`npc-${combat.turn}`} view={view} combat={combat} run={run} />}
        <AddFighter key={`add-${combat.id}`} view={view} combat={combat} run={run} />
      </div>
    </section>
  );
}
