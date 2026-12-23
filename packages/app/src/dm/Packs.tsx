// The campaign's content: the packs loaded, adding one from a file and removing it.
import { useState } from 'react';
import { packUses, type CampaignState, type PackUse, type Skipped } from '@twentide/core';
import type { DeskBridge, LoadedPack, PickedPack } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { commandLabel } from '../shared/outcome.ts';
import { Btn, Panel, PanelHeader, Warning } from '../ui/kit.tsx';

interface Props {
  readonly bridge: DeskBridge
  readonly state: CampaignState
  readonly packs: readonly LoadedPack[]
  readonly unreadable: readonly string[]
  readonly skipped: readonly Skipped[]
  /** A pack can be added from a file. */
  readonly addable: boolean
}

/** Asks before a pack goes, or says what still uses it. */
function Removal({ pack, uses, busy, onConfirm, onCancel }: {
  readonly pack: string
  readonly uses: readonly PackUse[]
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const holder = (use: PackUse): string =>
    use.kind === 'request' ? t('dm.packs.request', { command: commandLabel(t, use.name) }) : use.kind === 'stash' ? t('stash.name') : use.name;
  return (
    <div role="alertdialog" aria-label={t('dm.packs.remove')} className="flex animate-in flex-col gap-3 rounded-md border border-pending/50 bg-pending/10 p-4 fade-in">
      <p className="m-0 font-medium">{t(uses.length > 0 ? 'dm.packs.inUse' : 'dm.packs.confirmRemove', { name: pack })}</p>
      {uses.length > 0 ? (
        <ul className="m-0 pl-5 text-sm">
          {uses.map((use, i) => (
            <li key={`${use.kind}:${use.name}:${i}`}>
              <strong>{holder(use)}</strong>: {use.ids.map((id) => nameOf(id, locale)).join(', ')}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{t('dm.packs.removeReopens')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {uses.length === 0 && (
          <Btn variant="danger" disabled={busy} onClick={onConfirm}>
            {t('dm.packs.remove')}
          </Btn>
        )}
        <Btn variant="outline" disabled={busy} onClick={onCancel}>
          {t(uses.length > 0 ? 'common.close' : 'common.cancel')}
        </Btn>
      </div>
    </div>
  );
}

/** What of the loaded packs does not count, because another pack changed. */
function SkippedContent({ skipped, titleOf }: { readonly skipped: readonly Skipped[], readonly titleOf: (pack: string) => string }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  return (
    <Warning>
      <details>
        <summary className="cursor-pointer">{t('dm.packs.skipped', { n: skipped.length })}</summary>
        <ul className="m-0 mt-2 max-h-64 overflow-y-auto pl-5 text-sm">
          {skipped.map((s) => (
            <li key={`${s.pack} ${s.entry} ${s.problem} ${s.what}`} className="break-words">
              <strong>{titleOf(s.pack)}</strong>, {nameOf(s.entry, locale)}: {t(`dm.packs.skipped.${s.problem}`, { what: s.what })}
            </li>
          ))}
        </ul>
      </details>
    </Warning>
  );
}

export function Packs({ bridge, state, packs, unreadable, skipped, addable }: Props) {
  const [removing, setRemoving] = useState<LoadedPack | null>(null);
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

  const remove = async (id: string): Promise<void> => {
    const needing = await bridge.removePack(id);
    if (needing !== null) throw new Error(t('dm.packs.needed', { ids: needing }));
    setRemoving(null);
  };

  return (
    <section className="flex flex-col gap-4">
      {unreadable.length > 0 && <Warning>{t('dm.packs.unreadable', { ids: unreadable.join(', ') })}</Warning>}
      {skipped.length > 0 && (
        <SkippedContent
          skipped={skipped}
          titleOf={(id) => {
            const pack = packs.find((p) => p.id === id);
            return pack ? titleOf(pack.title) : id;
          }}
        />
      )}
      {error && <Warning>{error}</Warning>}
      <Panel>
        <PanelHeader title={t('dm.packs.title')} />
        <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
          {packs.map((pack) => (
            <li key={pack.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
              <strong>{titleOf(pack.title)}</strong>
              <span className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                {pack.version} · {t(pack.added ? 'dm.packs.added' : 'dm.packs.builtIn')}
                {pack.added && (
                  <Btn variant="outline" disabled={busy} onClick={() => setRemoving(pack)}>
                    {t('dm.packs.remove')}
                  </Btn>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-start gap-3 border-t border-border p-4 empty:hidden">
          {removing && (
            <Removal
              pack={titleOf(removing.title)}
              uses={packUses(state, removing.id)}
              busy={busy}
              onConfirm={() => void attempt(() => remove(removing.id))}
              onCancel={() => setRemoving(null)}
            />
          )}
          {addable && (
            <>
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
                    <Btn variant="primary" disabled={busy} onClick={() => void attempt(async () => bridge.addPack(picked.id).then(() => setPicked(null)))}>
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
            </>
          )}
        </div>
      </Panel>
    </section>
  );
}
