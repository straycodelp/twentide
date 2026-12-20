// What players see of a monster added without a choice of its own: a campaign setting, the DM's alone.
import type { CampaignState, MonsterRevealSetting } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Panel, Segmented } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const LEVELS: readonly MonsterRevealSetting[] = ['hidden', 'name', 'band'];

export function MonsterSetting({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  return (
    <Panel className="flex flex-col gap-3 p-4">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('dm.monsterReveal')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('dm.monsterRevealHint')}</p>
      <Segmented<MonsterRevealSetting>
        label={t('dm.monsterReveal')}
        value={state.campaign.settings.monsterReveal ?? 'name'}
        options={LEVELS.map((id) => ({ id, label: t(`fight.reveal.${id}`) }))}
        onChange={(value) => void run('setSetting', { key: 'monsterReveal', value })}
      />
    </Panel>
  );
}
