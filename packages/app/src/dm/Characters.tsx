import { ArrowLeft, Users } from 'lucide-react';
import { useState } from 'react';
import { characterFile, characterFileName, isNpc, type CampaignState, type Character, type DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { classLine } from '../shared/class-line.ts';
import { downloadJson } from '../shared/download.ts';
import { PlayControls } from '../shared/Play.tsx';
import { Sheet } from '../shared/Sheet.tsx';
import { Stash } from '../shared/Stash.tsx';
import { Fold } from '../ui/Fold.tsx';
import { Btn, EmptyState, Overlay, PageHeader, Panel } from '../ui/kit.tsx';
import { CharacterActions } from './CharacterActions.tsx';
import type { Run } from './desk.ts';
import { NewCharacter } from './NewCharacter.tsx';
import { apart } from './npcs.ts';
import { NPC, OwnerSelect } from './OwnerSelect.tsx';
import { Roster } from './Roster.tsx';

/** Who plays the character: what the DM manages and a player does not. */
function Manage({ character, state, run, onArchived }: { readonly character: Character, readonly state: CampaignState, readonly run: Run, readonly onArchived: () => void }) {
  const { t } = useI18n();
  const give = async (to: string): Promise<void> => {
    const at = { character: character.id };
    const person = to === '' || to === NPC ? null : to;
    if (person !== character.owner && !(await run('assignCharacter', { ...at, person }))) return;
    if (person === null && character.npc !== (to === NPC)) await run('setNpc', { ...at, npc: to === NPC });
  };
  return (
    <Panel className="mt-6 flex flex-col gap-3 p-4">
      <label className="m-0">
        {t('dm.chars.owner')}
        <OwnerSelect state={state} value={isNpc(character) ? NPC : (character.owner ?? '')} onChange={(to) => void give(to)} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-prose text-sm leading-relaxed text-muted-foreground">{t('dm.chars.exportHint')}</p>
        <Btn size="sm" variant="outline" onClick={() => downloadJson(characterFileName(character.name), characterFile([character]))}>
          {t('dm.chars.export')}
        </Btn>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-prose text-sm leading-relaxed text-muted-foreground">{t('dm.chars.archiveHint')}</p>
        <Btn size="sm" variant="outline" onClick={() => void run('archiveCharacter', { character: character.id }).then((done) => done && onArchived())}>
          {t('dm.chars.archive')}
        </Btn>
      </div>
    </Panel>
  );
}

/** Characters put away: still the DM's to open, and to bring back. */
function Archived({ characters, run, onOpen }: { readonly characters: readonly Character[], readonly run: Run, readonly onOpen: (id: string) => void }) {
  const { t, locale } = useI18n();
  const content = useContent();
  return (
    <Fold title={t('dm.chars.archived', { count: characters.length })}>
      <p className="m-0 mb-2 text-sm text-muted-foreground">{t('dm.chars.archivedHint')}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {characters.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
            <button type="button" className="min-h-11 min-w-0 flex-1 border-0 bg-transparent p-0 text-left font-normal text-foreground" onClick={() => onOpen(c.id)}>
              <span className="block font-serif text-lg font-semibold">{c.name}</span>
              <span className="block text-sm text-muted-foreground">{classLine(content, c.classes, locale)}</span>
            </button>
            <Btn size="sm" variant="outline" aria-label={t('dm.chars.restoreOf', { name: c.name })} onClick={() => void run('restoreCharacter', { character: c.id })}>
              {t('dm.chars.restore')}
            </Btn>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** The party as a roster; the chosen character opens as its sheet. */
export function Characters({ view, run, picked, onPick: setPicked }: {
  readonly view: DmView
  readonly run: Run
  /** The character whose sheet is open. */
  readonly picked: string | null
  readonly onPick: (id: string | null) => void
}) {
  const { t, locale } = useI18n();
  const { derive } = useContent();
  const everyone = Object.values(view.state.characters).toSorted((a, b) => a.name.localeCompare(b.name, locale));
  const characters = everyone.filter((c) => !c.archived);
  const archived = everyone.filter((c) => c.archived);
  const { party, npcs } = apart(characters);
  const [creating, setCreating] = useState(false);
  const current = everyone.find((c) => c.id === picked);
  const sheetOf = (c: Character) => view.derived[c.id] ?? derive(c);
  const playerOf = (c: Character): string | null => (c.owner === null ? null : (view.state.members[c.owner]?.name ?? null));
  const rowsOf = (list: readonly Character[]) => list.map((c) => ({ character: c, sheet: sheetOf(c), player: playerOf(c) }));
  const send = (type: string, args: Record<string, unknown>): void => void run(type, args);
  const experience = view.state.campaign.settings.advancement === 'experience';

  if (current) {
    const sheet = sheetOf(current);
    const player = playerOf(current);
    return (
      <section className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Btn size="sm" variant="ghost" onClick={() => setPicked(null)}>
            <ArrowLeft className="size-4" /> {t('dm.chars.title')}
          </Btn>
          {player && <span className="text-sm text-muted-foreground">{t('dm.chars.playedBy', { name: player })}</span>}
        </div>
        <div key={current.id}>
          <Sheet
            character={current}
            sheet={sheet}
            send={send}
            editing="build"
            canForce
            experience={experience}
            waiting={Object.values(view.state.pending).map((p) => p.command)}
            combat={view.state.combat?.id ?? null}
            party={characters.map((c) => ({ id: c.id, name: c.name, mine: true, effects: c.effects }))}
            play={sheet && <PlayControls character={current} sheet={sheet} send={send} />}
            manage={<Manage character={current} state={view.state} run={run} onArchived={() => setPicked(null)} />}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={t('dm.chars.title')}
        sub={t('dm.chars.count', { count: party.length })}
        action={<CharacterActions characters={characters} run={run} experience={experience} onNew={() => setCreating(true)} />}
      />
      <Overlay open={creating} onClose={() => setCreating(false)} title={t('dm.chars.new')}>
        <NewCharacter state={view.state} run={run} onCreated={setPicked} onClose={() => setCreating(false)} />
      </Overlay>
      {characters.length === 0 ? (
        <EmptyState icon={<Users className="size-8" />} title={t('dm.chars.empty')} text={t('dm.chars.emptyHint')} />
      ) : (
        party.length > 0 && <Roster rows={rowsOf(party)} experience={experience} onOpen={setPicked} />
      )}
      {npcs.length > 0 && (
        <section className="npcs flex flex-col gap-2">
          <h3 className="m-0 font-serif text-2xl font-semibold">{t('dm.chars.npcs')}</h3>
          <Roster rows={rowsOf(npcs)} experience={experience} onOpen={setPicked} />
        </section>
      )}
      <Stash stash={view.state.stash} party={characters.map((c) => ({ id: c.id, name: c.name }))} send={send} isDm />
      {archived.length > 0 && <Archived characters={archived} run={run} onOpen={setPicked} />}
    </section>
  );
}
