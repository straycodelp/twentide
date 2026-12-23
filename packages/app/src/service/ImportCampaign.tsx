// A campaign made from a backup of this device: sent and checked first, made once the DM confirms.
import { useState } from 'react';
import type { PickedCampaign } from '@twentide/server/bridge';
import { useFileProblem } from '../dm/file-problem.ts';
import { useI18n } from '../i18n/index.ts';
import { dmPage } from '../route.ts';
import { Btn, Warning } from '../ui/kit.tsx';
import { importCampaign, newOperation } from './api.ts';
import { pickCampaign } from './files.ts';
import { useAttempt } from './useAttempt.ts';

/** `operation`: sent again after a lost answer, it makes no second campaign. */
type Picked = PickedCampaign & { readonly operation: string };

export function ImportCampaign() {
  const { t, locale } = useI18n();
  const fileProblem = useFileProblem();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { busy, problem, attempt, clear } = useAttempt();

  const pick = async (): Promise<void> => {
    setRefused(null);
    clear();
    try {
      const found = await pickCampaign(() => setSending(true));
      if (found) setPicked({ ...found, operation: newOperation() });
    } catch (failure) {
      setRefused(fileProblem(failure));
    }
    setSending(false);
  };

  const make = ({ operation, id }: Picked): Promise<void> => attempt(async () => location.assign(dmPage((await importCampaign(operation, id)).slug)));

  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <p className="m-0 text-sm text-muted-foreground">{t('web.import.hint')}</p>
      {refused && <Warning>{refused}</Warning>}
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
      {picked ? (
        <div role="alertdialog" aria-label={t('web.import.title')} className="flex animate-in flex-col gap-3 rounded-md border border-pending/50 bg-pending/10 p-4 fade-in">
          <p className="m-0 font-medium">
            {t('web.import.confirm', { name: picked.name, date: picked.lastChange ? new Date(picked.lastChange).toLocaleString(locale) : t('common.unknown') })}
          </p>
          <p className="m-0 text-sm text-muted-foreground">{t('web.import.newTable')}</p>
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" disabled={busy} onClick={() => void make(picked)}>
              {t('web.import.do')}
            </Btn>
            <Btn variant="outline" disabled={busy} onClick={() => {
              setPicked(null);
              clear();
            }}>
              {t('common.cancel')}
            </Btn>
          </div>
        </div>
      ) : (
        <Btn variant="outline" disabled={sending} onClick={() => void pick()}>
          {t('web.import.pick')}
        </Btn>
      )}
      {(sending || busy) && (
        <p className="m-0 text-sm text-muted-foreground" role="status">
          {t(sending ? 'web.import.sending' : 'web.import.doing')}
        </p>
      )}
    </div>
  );
}
