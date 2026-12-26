import type { Character, CharacterId, DmView } from '@twentide/core';
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { apart } from './npcs.ts';

/** The characters who may fight: the party all picked to begin with, the NPCs none. `inside`: those who enter anyway. */
export function usePickedCharacters(view: DmView, inside: readonly CharacterId[] = []) {
  const { party, npcs: all } = apart(Object.values(view.state.characters).filter((c) => !c.archived));
  const npcs = all.filter((c) => !inside.includes(c.id));
  /** Those whose box is not as it began. */
  const [changed, setChanged] = useState<readonly CharacterId[]>([]);
  const toggle = (id: CharacterId): void => setChanged(changed.includes(id) ? changed.filter((x) => x !== id) : [...changed, id]);
  const picked = [...party.filter((c) => !changed.includes(c.id)), ...npcs.filter((c) => changed.includes(c.id))].map((c) => c.id);
  return { party, npcs, picked, toggle };
}

function Boxes({ legend, characters, picked, toggle }: { readonly legend: string, readonly characters: readonly Character[], readonly picked: readonly CharacterId[], readonly toggle: (id: CharacterId) => void }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1 p-0 font-serif text-lg font-semibold text-foreground">{legend}</legend>
      {characters.map((c) => (
        <label key={c.id} className="m-0 flex min-h-11 flex-row items-center gap-2 text-base text-foreground">
          <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
          {c.name}
        </label>
      ))}
    </fieldset>
  );
}

export function PickCharacters({ party, npcs, picked, toggle }: ReturnType<typeof usePickedCharacters>) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      {party.length > 0 ? <Boxes legend={t('fight.who')} characters={party} picked={picked} toggle={toggle} /> : <p className="m-0 text-muted-foreground">{t('fight.noCharacters')}</p>}
      {npcs.length > 0 && <Boxes legend={t('dm.chars.npcs')} characters={npcs} picked={picked} toggle={toggle} />}
    </div>
  );
}
