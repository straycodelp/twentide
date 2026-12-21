// How the characters advance: the DM gives each level or gives points and the levels fall due. The DM's alone.
import type { CampaignState } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Panel, Segmented } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

type Advancement = 'levels' | 'experience';

export function AdvancementSetting({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  return (
    <Panel className="flex flex-col gap-3 p-4">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('dm.advancement')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('dm.advancementHint')}</p>
      <Segmented<Advancement>
        label={t('dm.advancement')}
        value={state.campaign.settings.advancement ?? 'levels'}
        options={(['levels', 'experience'] as const).map((id) => ({ id, label: t(`advancement.${id}`) }))}
        onChange={(value) => void run('setSetting', { key: 'advancement', value })}
      />
    </Panel>
  );
}
