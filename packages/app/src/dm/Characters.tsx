import { ArrowLeft, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { characterFile, characterFileName, type CampaignState, type Character, type DmView } from '@twentide/core';
import { characterId } from '../ids.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { classLine } from '../shared/Sheet.tsx';
import { downloadJson } from '../shared/download.ts';
import { ContentSelect } from '../shared/ContentSelect.tsx';
import { PlayControls } from '../shared/Play.tsx';
import { Sheet } from '../shared/Sheet.tsx';
import { Stash } from '../shared/Stash.tsx';
import { Fold } from '../ui/Fold.tsx';
import { Btn, EmptyState, Overlay, PageHeader, Panel } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { GainLevels } from './GainLevels.tsx';
import { GiveExperience } from './GiveExperience.tsx';
import { ImportCharacters } from './ImportCharacters.tsx';
import { PartyCard } from './PartyCard.tsx';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const STANDARD_ARRAY: Readonly<Record<(typeof ABILITIES)[number], number>> = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };

function OwnerSelect({ state, value, onChange }: { readonly state: CampaignState, readonly value: string, readonly onChange: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('common.none')}</option>
      {Object.entries(state.members)
        .filter(([, m]) => m.role === 'player')
        .map(([id, m]) => (
          <option key={id} value={id}>
            {m.name}
          </option>
        ))}
    </select>
  );
}

function NewCharacter({ state, run, onCreated, onClose }: { readonly state: CampaignState, readonly run: Run, readonly onCreated: (id: string) => void, readonly onClose: () => void }) {
  const { t } = useI18n();
  const { idsOfKind } = useContent();
  const [name, setName] = useState('');
  const [species, setSpecies] = useState(() => idsOfKind('species')[0] ?? '');
  const [background, setBackground] = useState(() => idsOfKind('background')[0] ?? '');
  const [cls, setCls] = useState(() => idsOfKind('class')[0] ?? '');
  const [abilities, setAbilities] = useState(STANDARD_ARRAY);
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async (): Promise<void> => {
    setBusy(true);
    const id = characterId();
    const made = await run('createCharacter', { id, name: name.trim(), species, background: background || null, abilities, class: cls });
    if (made && owner) await run('assignCharacter', { character: id, person: owner });
    setBusy(false);
    if (made) {
      onClose();
      onCreated(id);
    }
  };

  return (
    <form
      className="flex flex-col gap-3 [&_label]:m-0"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label>
        {t('dm.chars.name')}
        <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          {t('dm.chars.species')}
          <ContentSelect kind="species" value={species} onChange={setSpecies} />
        </label>
        <label>
          {t('dm.chars.background')}
          <ContentSelect kind="background" value={background} onChange={setBackground} allowNone />
        </label>
        <label>
          {t('dm.chars.class')}
          <ContentSelect kind="class" value={cls} onChange={setCls} />
        </label>
        <label>
          {t('dm.chars.owner')}
          <OwnerSelect state={state} value={owner} onChange={setOwner} />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ABILITIES.map((a) => (
          <label key={a}>
            {t(`ability.${a}` as MessageKey)}
            <input className="w-full text-center tabular-nums" type="number" min={1} max={30} value={abilities[a]} onChange={(e) => setAbilities({ ...abilities, [a]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <Btn variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Btn>
        <Btn type="submit" variant="primary" disabled={busy || !name.trim()}>
          {t('dm.chars.create')}
        </Btn>
      </div>
    </form>
  );
}

/** Who plays the character: what the DM manages and a player does not. */
function Manage({ character, state, run, onArchived }: { readonly character: Character, readonly state: CampaignState, readonly run: Run, readonly onArchived: () => void }) {
  const { t } = useI18n();
  return (
    <Panel className="mt-6 flex flex-col gap-3 p-4">
      <label className="m-0">
        {t('dm.chars.owner')}
        <OwnerSelect state={state} value={character.owner ?? ''} onChange={(id) => void run('assignCharacter', { character: character.id, person: id || null })} />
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

/** The party as cards; the chosen character opens as its sheet. */
export function Characters({ view, run, picked, onPick: setPicked }: {
  readonly view: DmView
  readonly run: Run
  /** The character whose sheet is open. */
  readonly picked: string | null
  readonly onPick: (id: string | null) => void
}) {
  const { t } = useI18n();
  const { derive } = useContent();
  const everyone = Object.values(view.state.characters);
  const characters = everyone.filter((c) => !c.archived);
  const archived = everyone.filter((c) => c.archived);
  const [creating, setCreating] = useState(false);
  const current = everyone.find((c) => c.id === picked);
  const sheetOf = (c: Character) => view.derived[c.id] ?? derive(c);
  const playerOf = (c: Character): string | null => (c.owner === null ? null : (view.state.members[c.owner]?.name ?? null));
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
        sub={t('dm.chars.count', { count: characters.length })}
        action={
          <div className="flex flex-wrap gap-2">
            {experience && <GiveExperience characters={characters} run={run} />}
            <GainLevels characters={characters} run={run} experience={experience} />
            <ImportCharacters run={run} />
            <Btn variant="primary" onClick={() => setCreating(true)}>
              <Plus className="size-4" /> {t('dm.chars.new')}
            </Btn>
          </div>
        }
      />
      <Overlay open={creating} onClose={() => setCreating(false)} title={t('dm.chars.new')}>
        <NewCharacter state={view.state} run={run} onCreated={setPicked} onClose={() => setCreating(false)} />
      </Overlay>
      {characters.length === 0 ? (
        <EmptyState icon={<Users className="size-8" />} title={t('dm.chars.empty')} text={t('dm.chars.emptyHint')} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {characters.map((c) => (
            <PartyCard key={c.id} character={c} sheet={sheetOf(c)} player={playerOf(c)} experience={experience} onOpen={() => setPicked(c.id)} />
          ))}
        </div>
      )}
      <Stash stash={view.state.stash} party={characters.map((c) => ({ id: c.id, name: c.name }))} send={send} isDm />
      {archived.length > 0 && <Archived characters={archived} run={run} onOpen={setPicked} />}
    </section>
  );
}
