import { useState } from 'react';
import type { CampaignState, Skipped } from '@twentide/core';
import type { BackupStatus, DeskBridge, LoadedPack, ReadOnly } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { PageHeader, Tabs } from '../ui/kit.tsx';
import { AdvancementSetting } from './AdvancementSetting.tsx';
import { Backups } from './Backups.tsx';
import type { Run } from './desk.ts';
import { DiceSetting } from './DiceSetting.tsx';
import { MonsterSetting } from './MonsterSetting.tsx';
import { Packs } from './Packs.tsx';
import { Permissions } from './Permissions.tsx';

type Part = 'permissions' | 'content' | 'backup';

interface Props {
  readonly name: string
  readonly state: CampaignState
  readonly run: Run
  readonly bridge: DeskBridge
  readonly backup: BackupStatus
  readonly packs: readonly LoadedPack[]
  readonly unreadable: readonly string[]
  readonly skipped: readonly Skipped[]
  /** The campaign is on a server, which makes no backups on this PC by itself. */
  readonly server: boolean
  readonly readOnly: ReadOnly | null
}

/** What belongs to the campaign, not to this device. */
export function CampaignSettings({ name, state, run, bridge, backup, packs, unreadable, skipped, server, readOnly }: Props) {
  const { t } = useI18n();
  const [part, setPart] = useState<Part>('permissions');
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title={t('dm.tab.campaign')} sub={name} />
      <Tabs<Part> value={part} onChange={setPart} tabs={[{ id: 'permissions', label: t('dm.tab.permissions') }, { id: 'content', label: t('dm.tab.content') }, { id: 'backup', label: t('dm.tab.backup') }]} />
      {part === 'permissions' && (
        <>
          <Permissions state={state} run={run} />
          <DiceSetting state={state} run={run} />
          <MonsterSetting state={state} run={run} />
          <AdvancementSetting state={state} run={run} />
        </>
      )}
      {part === 'content' && <Packs bridge={bridge} state={state} packs={packs} unreadable={unreadable} skipped={skipped} readOnly={readOnly} />}
      {part === 'backup' && <Backups bridge={bridge} status={backup} server={server} readOnly={readOnly !== null} />}
    </section>
  );
}
