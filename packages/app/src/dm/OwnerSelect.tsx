import type { CampaignState } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';

/** Which player a character is given to, or nobody. */
export function OwnerSelect({ state, value, onChange }: { readonly state: CampaignState, readonly value: string, readonly onChange: (id: string) => void }) {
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
