import { useState } from 'react';
import type { CampaignState } from '@twentide/core';
import { characterId } from '../ids.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ContentSelect } from '../shared/ContentSelect.tsx';
import { useContent } from '../shared/content-context.ts';
import { Btn } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { NPC, OwnerSelect } from './OwnerSelect.tsx';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const STANDARD_ARRAY: Readonly<Record<(typeof ABILITIES)[number], number>> = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };

interface Props {
  readonly state: CampaignState
  readonly run: Run
  /** The player it is given to, unless the DM picks another. */
  readonly player?: string
  readonly onCreated?: (id: string) => void
  readonly onClose: () => void
}

/** The form that makes a character, to be shown in a dialog. */
export function NewCharacter({ state, run, player = '', onCreated, onClose }: Props) {
  const { t } = useI18n();
  const { idsOfKind } = useContent();
  const [name, setName] = useState('');
  const [species, setSpecies] = useState(() => idsOfKind('species')[0] ?? '');
  const [background, setBackground] = useState(() => idsOfKind('background')[0] ?? '');
  const [cls, setCls] = useState(() => idsOfKind('class')[0] ?? '');
  const [abilities, setAbilities] = useState(STANDARD_ARRAY);
  const [owner, setOwner] = useState(player);
  const [busy, setBusy] = useState(false);

  const create = async (): Promise<void> => {
    setBusy(true);
    const id = characterId();
    const made = await run('createCharacter', { id, name: name.trim(), species, background: background || null, abilities, class: cls, ...(owner === NPC && { npc: true }) });
    if (made && owner && owner !== NPC) await run('assignCharacter', { character: id, person: owner });
    setBusy(false);
    if (made) {
      onClose();
      onCreated?.(id);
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
