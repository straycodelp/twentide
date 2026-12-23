// The devices a player enters from, and revoking one.
import { useEffect, useState } from 'react';
import type { CampaignState } from '@twentide/core';
import type { DeskBridge, MemberDevice } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Badge, Warning } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

export function Devices({ bridge, person, name, devices, accounts, run }: {
  readonly bridge: DeskBridge
  readonly person: string
  readonly name: string
  readonly devices: CampaignState['devices']
  /** Players may have accounts here. */
  readonly accounts: boolean
  readonly run: Run
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<readonly MemberDevice[]>([]);
  const [failed, setFailed] = useState(false);
  const count = Object.values(devices).filter((d) => d.person === person && !d.revoked).length;
  useEffect(() => {
    if (!open) return;
    let current = true;
    bridge.devices().then(
      (all) => {
        if (!current) return;
        setFailed(false);
        setFound(all.filter((d) => d.person === person));
      },
      (error: unknown) => {
        console.warn(error);
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, open, person, devices]);
  if (count === 0) return <span className="text-sm text-muted-foreground">{t('dm.members.devices', { count })}</span>;
  return (
    <details className="w-full text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-muted-foreground" aria-label={`${t('dm.devices.listOf', { name })} (${count})`}>
        {t('dm.members.devices', { count })}
      </summary>
      {failed && <Warning className="mt-2">{t('dm.devices.failed')}</Warning>}
      <ul className="m-0 list-none p-0">
        {found.map((d) => {
          const date = new Date(d.admitted).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
          return (
            <li key={d.key} className="flex flex-wrap items-center gap-2 pt-2">
              <span className="min-w-0 flex-1">
                <span className="block">{t('dm.devices.admitted', { date })}</span>
                {d.byAccount && <span className="block text-muted-foreground">{t('dm.devices.byAccount')}</span>}
              </span>
              {d.connected && <Badge tone="accent">{t('dm.devices.connected')}</Badge>}
              <ConfirmButton
                label={t('dm.devices.revoke')}
                question={t(accounts ? 'dm.devices.revokeConfirm' : 'dm.devices.revokeConfirmPc', { date, name })}
                onConfirm={() => void run('revokeDevice', { device: d.key })}
              />
            </li>
          );
        })}
      </ul>
    </details>
  );
}
