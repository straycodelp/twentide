import { useState } from 'react';
import type { CampaignState, Character, DmView } from '@twentide/core';
import { characterId } from '../ids.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { PlayControls } from '../shared/Play.tsx';
import { Sheet } from '../shared/Sheet.tsx';
import type { Run } from './desk.ts';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const STANDARD_ARRAY: Readonly<Record<(typeof ABILITIES)[number], number>> = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };

function ContentSelect({ kind, value, onChange, allowNone = false }: {
  readonly kind: string
  readonly value: string
  readonly onChange: (id: string) => void
  readonly allowNone?: boolean
}) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowNone && <option value="">{t('common.none')}</option>}
      {idsOfKind(kind).map((id) => (
        <option key={id} value={id}>
          {nameOf(id, locale)}
        </option>
      ))}
    </select>
  );
}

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

function NewCharacter({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  const { idsOfKind } = useContent();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [species, setSpecies] = useState(() => idsOfKind('species')[0] ?? '');
  const [background, setBackground] = useState(() => idsOfKind('background')[0] ?? '');
  const [cls, setCls] = useState(() => idsOfKind('class')[0] ?? '');
  const [abilities, setAbilities] = useState(STANDARD_ARRAY);
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return <button onClick={() => setOpen(true)}>{t('dm.chars.new')}</button>;

  const create = async (): Promise<void> => {
    setBusy(true);
    const id = characterId();
    const made = await run('createCharacter', { id, name: name.trim(), species, background: background || null, abilities, class: cls });
    if (made && owner) await run('assignCharacter', { character: id, person: owner });
    setBusy(false);
    if (made) {
      setOpen(false);
      setName('');
    }
  };

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label>
        {t('dm.chars.name')}
        <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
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
      <div className="row abilities-form">
        {ABILITIES.map((a) => (
          <label key={a}>
            {t(`ability.${a}` as MessageKey)}
            <input type="number" min={1} max={30} value={abilities[a]} onChange={(e) => setAbilities({ ...abilities, [a]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <label>
        {t('dm.chars.owner')}
        <OwnerSelect state={state} value={owner} onChange={setOwner} />
      </label>
      <div className="row">
        <button type="submit" disabled={busy || !name.trim()}>
          {t('dm.chars.create')}
        </button>
        <button type="button" className="secondary" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

function CharacterCard({ character, view, run }: { readonly character: Character, readonly view: DmView, readonly run: Run }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  const [cls, setCls] = useState(character.classes[0]?.class ?? '');
  const total = character.classes.reduce((sum, c) => sum + c.levels, 0);
  const has = character.classes.some((c) => c.class === cls);
  const sheet = view.derived[character.id] ?? null;
  return (
    <div className="card">
      <Sheet character={character} sheet={sheet} send={(type, args) => void run(type, args)}>
        {sheet && (
          <details className="help">
            <summary>{t('play.title')}</summary>
            <PlayControls character={character} sheet={sheet} send={(type, args) => void run(type, args)} />
          </details>
        )}
      </Sheet>
      <label>
        {t('dm.chars.owner')}
        <OwnerSelect state={view.state} value={character.owner ?? ''} onChange={(id) => void run('assignCharacter', { character: character.id, person: id || null })} />
      </label>
      <div className="row">
        <select value={cls} onChange={(e) => setCls(e.target.value)}>
          {idsOfKind('class').map((id) => (
            <option key={id} value={id}>
              {nameOf(id, locale)}
            </option>
          ))}
        </select>
        <button onClick={() => void run('gainLevel', { character: character.id, class: cls })}>{t('dm.chars.addLevel')}</button>
        <button className="secondary" disabled={!has || total <= 1} onClick={() => void run('removeLevel', { character: character.id, class: cls })}>
          {t('dm.chars.removeLevel')}
        </button>
      </div>
    </div>
  );
}

export function Characters({ view, run }: { readonly view: DmView, readonly run: Run }) {
  const { t } = useI18n();
  const characters = Object.values(view.state.characters);
  return (
    <section>
      <h2>{t('dm.chars.title')}</h2>
      {characters.length === 0 && <p className="muted">{t('dm.chars.empty')}</p>}
      <NewCharacter state={view.state} run={run} />
      {characters.map((c) => (
        <CharacterCard key={c.id} character={c} view={view} run={run} />
      ))}
    </section>
  );
}
