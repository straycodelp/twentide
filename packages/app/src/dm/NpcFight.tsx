// An NPC in the fight: what players see of it, and what it can do, on its turn or read from its name.
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { isNpc, type Character, type Combat, type CombatantId, type DerivedSheet, type DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { ACTIVATIONS, type Activation } from '../shared/activation.ts';
import { DeathSaves, isDown } from '../shared/DeathSaves.tsx';
import { TurnActions } from '../shared/TurnActions.tsx';
import { IconBtn, Overlay, Panel, PanelHeader, Segmented } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import type { Run } from './desk.ts';
import { Reveal } from './MonsterEdit.tsx';

interface Npc {
  readonly character: Character
  readonly sheet: DerivedSheet
}

/** The NPC a combatant is, with its sheet; null for any other, or when its sheet cannot be made. */
export function npcOf(view: DmView, combat: Combat, id: CombatantId | null): Npc | null {
  const c = id === null ? undefined : combat.combatants[id];
  if (c?.kind !== 'character') return null;
  const character = view.state.characters[c.character];
  const sheet = view.derived[c.character];
  return character && sheet && isNpc(character) ? { character, sheet } : null;
}

function Actions({ npc: { character, sheet }, view, combat, run }: { readonly npc: Npc, readonly view: DmView, readonly combat: Combat, readonly run: Run }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Activation>('action');
  if (isDown(character, sheet)) return <DeathSaves character={character} sheet={sheet} send={(type, args) => void run(type, args)} disabled={false} />;
  const party = Object.values(view.state.characters).filter((c) => !c.archived).map((c) => ({ id: c.id, name: c.name, mine: true, effects: c.effects }));
  return (
    <div className="flex flex-col gap-2">
      <Segmented label={t('turn.what')} value={tab} onChange={setTab} options={ACTIVATIONS.map((a) => ({ id: a, label: t(a === 'bonus' ? 'actions.bonusShort' : `actions.${a}`) }))} />
      <div key={tab}>
        <TurnActions activation={tab} character={character} sheet={sheet} send={(type, args) => void run(type, args)} disabled={false} party={party} combat={combat.id} />
      </div>
    </div>
  );
}

/** Beside the order, on its turn. */
export function NpcTurn({ view, combat, run }: { readonly view: DmView, readonly combat: Combat, readonly run: Run }) {
  const npc = npcOf(view, combat, combat.turn);
  if (!npc) return null;
  return (
    <Panel className="npc-turn">
      <PanelHeader title={npc.character.name} />
      <div className="p-4">
        <Actions npc={npc} view={view} combat={combat} run={run} />
      </div>
    </Panel>
  );
}

/** From its name, at any time: a reaction, or its turn where there is no room beside the order. */
export function NpcRead({ view, combat, id, run, onClose }: { readonly view: DmView, readonly combat: Combat, readonly id: CombatantId | null, readonly run: Run, readonly onClose: () => void }) {
  const npc = npcOf(view, combat, id);
  if (!npc) return null;
  return (
    <Overlay open onClose={onClose} title={npc.character.name}>
      <Actions npc={npc} view={view} combat={combat} run={run} />
    </Overlay>
  );
}

/** The button at the end of its row. */
export function NpcEdit({ view, combat, id, run }: { readonly view: DmView, readonly combat: Combat, readonly id: CombatantId, readonly run: Run }) {
  const { t } = useI18n();
  const c = combat.combatants[id];
  const character = c?.kind === 'character' ? view.state.characters[c.character] : undefined;
  if (!c || !character || !isNpc(character)) return null;
  return (
    <Popover
      title={character.name}
      align="end"
      trigger={({ toggle }) => (
        <IconBtn label={t('fight.editMonster', { name: character.name })} onClick={toggle}>
          <Pencil className="size-5" aria-hidden />
        </IconBtn>
      )}
    >
      {() => <Reveal combat={combat} id={id} reveal={c.reveal} bandless={view.derived[character.id] === undefined} run={run} />}
    </Popover>
  );
}
