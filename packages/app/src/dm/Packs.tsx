// The campaign's content: the packs loaded, and adding one from a file.
import { useState } from 'react';
import type { DeskBridge, LoadedPack, PickedPack } from '@twentide/desktop/bridge';
import { useI18n } from '../i18n/index.ts';
import { Btn, Panel, PanelHeader, Warning } from '../ui/kit.tsx';

interface Props {
  readonly bridge: DeskBridge
  readonly packs: readonly LoadedPack[]
  readonly unreadable: readonly string[]
}

export function Packs({ bridge, packs, unreadable }: Props) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState<PickedPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleOf = (title: LoadedPack['title']): string => title[locale] ?? title.en ?? title.it ?? '';

  const attempt = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
    setBusy(false);
  };

  return (
    <section className="flex flex-col gap-4">
      {unreadable.length > 0 && <Warning>{t('dm.packs.unreadable', { ids: unreadable.join(', ') })}</Warning>}
      {error && <Warning>{error}</Warning>}
      <Panel>
        <PanelHeader title={t('dm.packs.title')} />
        <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
          {packs.map((pack) => (
            <li key={pack.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
              <strong>{titleOf(pack.title)}</strong>
              <span className="text-sm text-muted-foreground">
                {pack.version} · {t(pack.added ? 'dm.packs.added' : 'dm.packs.builtIn')}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-start gap-3 border-t border-border p-4">
          <p className="m-0 text-sm text-muted-foreground">{t('dm.packs.hint')}</p>
          {picked && picked.problem !== null && (
            <Warning>
              {t(`dm.packs.problem.${picked.problem}`)}
              {picked.detail && <span className="block text-sm break-words opacity-80">{picked.detail}</span>}
            </Warning>
          )}
          {picked && picked.problem === null ? (
            <div role="alertdialog" aria-label={t('dm.packs.add')} className="flex animate-in flex-col gap-3 rounded-md border border-pending/50 bg-pending/10 p-4 fade-in">
              <p className="m-0 font-medium">
                {t(picked.replaces === null ? 'dm.packs.confirm' : 'dm.packs.update', {
                  name: titleOf(picked.title),
                  version: picked.version,
                  before: picked.replaces ?? '',
                  entries: String(picked.entries),
                })}
              </p>
              <p className="m-0 text-sm text-muted-foreground">
                {t(picked.visibility === 'players' ? 'dm.packs.toPlayers' : 'dm.packs.dmOnly')} {t('dm.packs.reopens')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Btn variant="primary" disabled={busy} onClick={() => void attempt(async () => bridge.addPack().then(() => setPicked(null)))}>
                  {t('dm.packs.confirmAdd')}
                </Btn>
                <Btn variant="outline" disabled={busy} onClick={() => setPicked(null)}>
                  {t('common.cancel')}
                </Btn>
              </div>
            </div>
          ) : (
            <Btn variant="outline" disabled={busy} onClick={() => void attempt(async () => setPicked(await bridge.pickPack()))}>
              {t('dm.packs.add')}
            </Btn>
          )}
        </div>
      </Panel>
    </section>
  );
}
