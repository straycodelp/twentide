import { useState } from 'react';
import type { CampaignState } from '@twentide/core';
import type { BackupStatus, DeskBridge } from '@twentide/desktop/bridge';
import { useI18n } from '../i18n/index.ts';
import { PageHeader, Tabs } from '../ui/kit.tsx';
import { Backups } from './Backups.tsx';
import type { Run } from './desk.ts';
import { Permissions } from './Permissions.tsx';

type Part = 'permissions' | 'backup';

interface Props {
  readonly name: string
  readonly state: CampaignState
  readonly run: Run
  readonly bridge: DeskBridge
  readonly backup: BackupStatus
}

/** What belongs to the campaign, not to this device. */
export function CampaignSettings({ name, state, run, bridge, backup }: Props) {
  const { t } = useI18n();
  const [part, setPart] = useState<Part>('permissions');
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title={t('dm.tab.campaign')} sub={name} />
      <Tabs<Part> value={part} onChange={setPart} tabs={[{ id: 'permissions', label: t('dm.tab.permissions') }, { id: 'backup', label: t('dm.tab.backup') }]} />
      {part === 'permissions' ? <Permissions state={state} run={run} /> : <Backups bridge={bridge} status={backup} />}
    </section>
  );
}
