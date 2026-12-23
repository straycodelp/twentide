import { useState } from 'react';
import type { BackupStatus, DeskBridge, PickedBackup } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Btn, Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import { useFileProblem } from './file-problem.ts';

/** Picks a backup, says what restoring it undoes, and restores once the DM confirms. */
export function Restore({ bridge, server = false, onRestored }: { readonly bridge: DeskBridge, readonly server?: boolean, readonly onRestored?: () => void }) {
  const { t, locale } = useI18n();
  const problemOf = useFileProblem();
  const [picked, setPicked] = useState<PickedBackup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(problemOf(failure));
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-3">
      {error && <Warning>{error}</Warning>}
      {picked ? (
        <div role="alertdialog" aria-label={t('dm.backup.restore')} className="flex animate-in flex-col gap-3 rounded-md border border-pending/50 bg-pending/10 p-4 text-left fade-in">
          <p className="m-0 font-medium">
            {t('dm.backup.confirm', {
              name: picked.name,
              date: picked.lastChange ? new Date(picked.lastChange).toLocaleString(locale) : t('common.unknown'),
            })}
          </p>
          <p className="m-0 text-sm text-muted-foreground">{t(picked.newKeys ? (server ? 'web.backup.newKeys' : 'dm.backup.newKeys') : server ? 'web.backup.undoes' : 'dm.backup.undoes')}</p>
          <div className="flex flex-wrap gap-2">
            <Btn variant="danger" disabled={busy} onClick={() => void attempt(async () => bridge.restoreBackup(picked.id).then(() => {
              onRestored?.();
              setPicked(null);
            }))}>
              {t('dm.backup.restore')}
            </Btn>
            <Btn variant="outline" disabled={busy} onClick={() => setPicked(null)}>
              {t('common.cancel')}
            </Btn>
          </div>
        </div>
      ) : (
        <Btn variant="outline" disabled={busy} onClick={() => void attempt(async () => setPicked(await bridge.pickBackup()))}>
          {t('dm.backup.pick')}
        </Btn>
      )}
    </div>
  );
}

/** The folder of this PC where backups go by themselves. */
function AutomaticBackups({ status, onChoose }: { readonly status: BackupStatus, readonly onChoose: () => void }) {
  const { t, locale } = useI18n();
  return (
    <Panel>
      <PanelHeader title={t('dm.backup.auto')} />
      <div className="flex flex-col items-start gap-3 p-4">
        <p className="m-0 text-sm text-muted-foreground">{t('dm.backup.anyPc')}</p>
        {status.folder ? <p className="m-0 rounded-md bg-sunken px-3 py-2 font-medium break-all">{status.folder}</p> : <Warning>{t('dm.backup.noFolder')}</Warning>}
        {status.failed && <Warning>{t('dm.backup.failed')}</Warning>}
        {status.onSameDisk && <Warning>{t('dm.backup.sameDisk')}</Warning>}
        {status.last && <p className="m-0 text-sm text-muted-foreground">{t('dm.backup.last', { date: new Date(status.last).toLocaleString(locale) })}</p>}
        <Btn variant="outline" onClick={onChoose}>{t('dm.backup.choose')}</Btn>
      </div>
    </Panel>
  );
}

/** `server`: the campaign is on a server, and its backups are files of this device. */
export function Backups({ bridge, status, server, readOnly }: { readonly bridge: DeskBridge, readonly status: BackupStatus, readonly server: boolean, readonly readOnly: boolean }) {
  const { t } = useI18n();
  const problemOf = useFileProblem();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = (work: () => Promise<void>): void => {
    setSaved(false);
    setError(null);
    setBusy(true);
    void work()
      .catch((failure: unknown) => setError(problemOf(failure)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="flex flex-col gap-4">
      {error && <Warning>{error}</Warning>}
      {!server && <AutomaticBackups status={status} onChoose={() => attempt(() => bridge.chooseBackupFolder())} />}
      <Panel>
        <PanelHeader title={t('dm.backup.manual')} />
        <div className="flex flex-col items-start gap-2 p-4">
          {server && <p className="m-0 text-sm text-muted-foreground">{t('web.backup.hint')}</p>}
          <Btn variant="primary" disabled={busy} onClick={() => attempt(async () => setSaved(await bridge.backupNow()))}>{t('dm.backup.save')}</Btn>
          {saved && <p className="m-0 text-sm text-muted-foreground" role="status">{t('dm.backup.saved')}</p>}
        </div>
      </Panel>
      {!readOnly && (
        <Panel>
          <PanelHeader title={t('dm.backup.restoreTitle')} />
          <div className="flex flex-col items-start p-4">
            <Restore bridge={bridge} server={server} />
          </div>
        </Panel>
      )}
      {!server && (
        <Panel>
          <PanelHeader title={t('dm.move.title')} />
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="m-0 text-sm text-muted-foreground">{t('dm.move.hint')}</p>
            <ConfirmButton size="md" label={t('dm.move.save')} question={t('dm.move.confirm')} disabled={busy} onConfirm={() => attempt(async () => void (await bridge.moveOut()))} />
          </div>
        </Panel>
      )}
    </section>
  );
}
