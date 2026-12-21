// Whether a player's die that is not the one of the rules waits for the DM: a campaign setting, the DM's alone.
import type { CampaignState } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Panel, Segmented } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const RULE = 'effectDiffers';
type Choice = 'ask' | 'trust';
const CHOICES: readonly Choice[] = ['ask', 'trust'];

export function DiceSetting({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  return (
    <Panel className="dice-setting flex flex-col gap-3 p-4">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('dm.dice')}</h3>
      <p className="m-0 text-sm text-muted-foreground">{t('dm.diceHint')}</p>
      <Segmented<Choice>
        label={t('dm.dice')}
        value={Object.hasOwn(state.campaign.houseRules, RULE) ? 'trust' : 'ask'}
        options={CHOICES.map((id) => ({ id, label: t(`dm.dice.${id}`) }))}
        onChange={(choice) => void run('setHouseRule', { rule: RULE, allow: choice === 'trust' })}
      />
    </Panel>
  );
}
