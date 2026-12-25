import type { CharacterId, DmView } from '@twentide/core';
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';

/** The characters who may fight, all picked to begin with, and the box to choose among them. */
export function usePickedCharacters(view: DmView) {
  const characters = Object.values(view.state.characters).filter((c) => !c.archived);
  const [left, setLeft] = useState<readonly CharacterId[]>([]);
  const toggle = (id: CharacterId, on: boolean): void => setLeft(on ? left.filter((x) => x !== id) : [...left, id]);
  return { characters, picked: characters.map((c) => c.id).filter((id) => !left.includes(id)), toggle };
}

export function PickCharacters({ characters, picked, toggle }: ReturnType<typeof usePickedCharacters>) {
  const { t } = useI18n();
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1 p-0 font-serif text-lg font-semibold text-foreground">{t('fight.who')}</legend>
      {characters.length === 0 && <p className="m-0 text-muted-foreground">{t('fight.noCharacters')}</p>}
      {characters.map((c) => (
        <label key={c.id} className="m-0 flex min-h-11 flex-row items-center gap-2 text-base text-foreground">
          <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={picked.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
          {c.name}
        </label>
      ))}
    </fieldset>
  );
}
