import { useState } from 'react';
import type { CampaignState, Skipped } from '@twentide/core';
import type { BackupStatus, DeskBridge, LoadedPack } from '@twentide/server/bridge';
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
  /** On a server no file of a PC can be picked: no backups, and no pack is added. */
  readonly server: boolean
}

/** What belongs to the campaign, not to this device. */
export function CampaignSettings({ name, state, run, bridge, backup, packs, unreadable, skipped, server }: Props) {
  const { t } = useI18n();
  const [part, setPart] = useState<Part>('permissions');
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title={t('dm.tab.campaign')} sub={name} />
      <Tabs<Part> value={part} onChange={setPart} tabs={[{ id: 'permissions', label: t('dm.tab.permissions') }, { id: 'content', label: t('dm.tab.content') }, ...(server ? [] : [{ id: 'backup' as const, label: t('dm.tab.backup') }])]} />
      {part === 'permissions' && (
        <>
          <Permissions state={state} run={run} />
          <DiceSetting state={state} run={run} />
          <MonsterSetting state={state} run={run} />
          <AdvancementSetting state={state} run={run} />
        </>
      )}
      {part === 'content' && <Packs bridge={bridge} state={state} packs={packs} unreadable={unreadable} skipped={skipped} addable={!server} />}
      {part === 'backup' && <Backups bridge={bridge} status={backup} />}
    </section>
  );
}
