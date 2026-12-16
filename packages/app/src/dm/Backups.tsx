import { useState } from 'react';
import type { BackupStatus, DeskBridge, PickedBackup } from '@twentide/desktop/bridge';
import { useI18n } from '../i18n/index.ts';

const message = (failure: unknown): string => (failure instanceof Error ? failure.message : String(failure));

/** Picks a backup, says what restoring it undoes, and restores once the DM confirms. */
export function Restore({ bridge }: { readonly bridge: DeskBridge }) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState<PickedBackup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(message(failure));
    }
    setBusy(false);
  };

  return (
    <div>
      {error && <p className="banner warning">{error}</p>}
      {picked ? (
        <div className="banner warning">
          <p>
            {t('dm.backup.confirm', {
              name: picked.name,
              date: picked.lastChange ? new Date(picked.lastChange).toLocaleString(locale) : t('common.unknown'),
            })}
          </p>
          <p>{t('dm.backup.undoes')}</p>
          <div className="row">
            <button disabled={busy} onClick={() => void attempt(async () => bridge.restoreBackup().then(() => setPicked(null)))}>
              {t('dm.backup.restore')}
            </button>
            <button className="secondary" disabled={busy} onClick={() => setPicked(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <button className="secondary" disabled={busy} onClick={() => void attempt(async () => setPicked(await bridge.pickBackup()))}>
          {t('dm.backup.pick')}
        </button>
      )}
    </div>
  );
}

export function Backups({ bridge, status }: { readonly bridge: DeskBridge, readonly status: BackupStatus }) {
  const { t, locale } = useI18n();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = (work: () => Promise<void>): void => {
    setSaved(false);
    setError(null);
    void work().catch((failure: unknown) => setError(message(failure)));
  };

  return (
    <>
      {error && <p className="banner warning">{error}</p>}
      <section className="card">
        <h2>{t('dm.backup.auto')}</h2>
        <p className="muted small">{t('dm.backup.thisPc')}</p>
        {status.folder ? <p>{status.folder}</p> : <p className="banner warning">{t('dm.backup.noFolder')}</p>}
        {status.failed && <p className="banner warning">{t('dm.backup.failed')}</p>}
        {status.onSameDisk && <p className="banner warning">{t('dm.backup.sameDisk')}</p>}
        {status.last && <p className="muted small">{t('dm.backup.last', { date: new Date(status.last).toLocaleString(locale) })}</p>}
        <button onClick={() => attempt(() => bridge.chooseBackupFolder())}>{t('dm.backup.choose')}</button>
      </section>
      <section className="card">
        <h2>{t('dm.backup.manual')}</h2>
        <button onClick={() => attempt(async () => setSaved(await bridge.backupNow()))}>{t('dm.backup.save')}</button>
        {saved && <p className="muted">{t('dm.backup.saved')}</p>}
      </section>
      <section className="card">
        <h2>{t('dm.backup.restoreTitle')}</h2>
        <Restore bridge={bridge} />
      </section>
    </>
  );
}
