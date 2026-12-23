// In place of a campaign that was taken to a server: it asks before it opens here.
import { useState } from 'react';
import type { DeskBridge, DeskSnapshot } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { LanguagePicker } from '../shared/LanguagePicker.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Gate } from '../ui/gate.tsx';
import { Btn, Warning } from '../ui/kit.tsx';
import { Restore } from './Backups.tsx';
import { useFileProblem } from './file-problem.ts';

interface Props {
  readonly bridge: DeskBridge
  readonly moved: NonNullable<DeskSnapshot['moved']>
  readonly onRestored: () => void
}

export function MovedCampaign({ bridge, moved, onRestored }: Props) {
  const { t, locale } = useI18n();
  const problemOf = useFileProblem();
  const [error, setError] = useState<string | null>(null);
  const attempt = (work: () => Promise<unknown>): void => {
    setError(null);
    void work().catch((failure: unknown) => setError(problemOf(failure)));
  };
  return (
    <Gate title={t('dm.moved.title')}>
      <LanguagePicker />
      <p>{t('dm.moved.body', { name: moved.name, date: new Date(moved.at).toLocaleString(locale) })}</p>
      {error && <Warning className="text-left">{error}</Warning>}
      <Restore bridge={bridge} onRestored={onRestored} />
      <Btn variant="outline" onClick={() => attempt(() => bridge.backupNow())}>
        {t('dm.moved.saveAgain')}
      </Btn>
      <ConfirmButton size="md" label={t('dm.moved.open')} question={t('dm.moved.openConfirm')} onConfirm={() => attempt(() => bridge.openHere())} />
    </Gate>
  );
}
