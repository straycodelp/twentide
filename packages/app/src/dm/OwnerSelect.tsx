import type { CampaignState } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';

/** Chosen in place of a player: a character of the story, that nobody is to play. No person has this id. */
export const NPC = 'npc';

/** Which player a character is given to, nobody yet, or nobody ever. */
export function OwnerSelect({ state, value, onChange }: { readonly state: CampaignState, readonly value: string, readonly onChange: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('dm.chars.nobodyYet')}</option>
      <option value={NPC}>{t('dm.chars.npc')}</option>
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
