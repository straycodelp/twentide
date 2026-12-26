// Automatic backups are off until a folder is chosen: a line says so once a campaign has something to lose.
import { useState } from 'react';
import { X } from 'lucide-react';
import type { DeskBridge } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { Btn, IconBtn, Warning } from '../ui/kit.tsx';

const toldKey = (campaign: string): string => `twentide-backups-offered:${campaign}`;

/** Closed by the DM, it does not come back for that campaign. A line in the page, so that it covers nothing. */
export function BackupOffer({ bridge, campaign }: { readonly bridge: DeskBridge, readonly campaign: string }) {
  const { t } = useI18n();
  const [closed, setClosed] = useState(() => localStorage.getItem(toldKey(campaign)) !== null);
  if (closed) return null;
  const close = (): void => {
    localStorage.setItem(toldKey(campaign), '1');
    setClosed(true);
  };
  return (
    <Warning className="mb-4 items-center">
      <span className="flex flex-wrap items-center justify-between gap-2">
        {t('dm.backup.offer')}
        <span className="flex items-center gap-1">
          <Btn size="sm" variant="outline" onClick={() => void bridge.chooseBackupFolder().catch((failure: unknown) => console.warn(failure))}>
            {t('dm.backup.choose')}
          </Btn>
          <IconBtn label={t('ui.dismiss')} onClick={close}>
            <X className="size-4" />
          </IconBtn>
        </span>
      </span>
    </Warning>
  );
}
