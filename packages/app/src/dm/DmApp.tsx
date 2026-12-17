import { useEffect, useState } from 'react';
import type { DeskBridge } from '@twentide/desktop/bridge';
import { loadContent, type Content } from '../content.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ContentContext } from '../shared/content-context.ts';
import { LanguagePicker } from '../shared/LanguagePicker.tsx';
import { Settings } from '../shared/Settings.tsx';
import { Shell } from '../shared/Shell.tsx';
import { HistoryList, Requests } from './Activity.tsx';
import { Backups, Restore } from './Backups.tsx';
import { Characters } from './Characters.tsx';
import { useDesk } from './desk.ts';
import { FightTab } from './Fight.tsx';
import { Players } from './JoinPanel.tsx';
import { Permissions } from './Permissions.tsx';

const TABS = ['join', 'requests', 'fight', 'characters', 'history', 'permissions', 'backup', 'settings'] as const;
type Tab = (typeof TABS)[number];

/** The tab that starts each group of the menu. */
const GROUPS: Readonly<Partial<Record<Tab, MessageKey>>> = { join: 'nav.session', characters: 'nav.prepare', history: 'nav.world', permissions: 'nav.settings' };

function NewCampaign({ bridge, onCreated }: { readonly bridge: DeskBridge, readonly onCreated: (code: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [dmName, setDmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      onCreated((await bridge.create({ name, dmName })).code);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  return (
    <form
      className="card center-card"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <LanguagePicker />
      <h2>{t('dm.new.title')}</h2>
      <label>
        {t('dm.new.campaignName')}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label>
        {t('dm.new.dmName')}
        <input value={dmName} maxLength={80} onChange={(e) => setDmName(e.target.value)} />
      </label>
      {error && <p className="banner warning">{error}</p>}
      <button type="submit" disabled={busy || !name.trim() || !dmName.trim()}>
        {t('dm.new.create')}
      </button>
      <hr />
      <Restore bridge={bridge} />
    </form>
  );
}

/** The program's packs, loaded once; `failed` when they cannot be. */
function useProgramContent(bridge: DeskBridge): { readonly content: Content | null, readonly failed: boolean } {
  const [state, setState] = useState<{ content: Content | null, failed: boolean }>({ content: null, failed: false });
  useEffect(() => {
    let active = true;
    void bridge
      .packs()
      .then((packs) => active && setState({ content: loadContent(packs), failed: false }))
      .catch(() => active && setState({ content: null, failed: true }));
    return () => {
      active = false;
    };
  }, [bridge]);
  return state;
}

export function DmApp({ bridge }: { readonly bridge: DeskBridge }) {
  const { t, locale } = useI18n();
  const { snapshot, run, error } = useDesk(bridge);
  const [tab, setTab] = useState<Tab>('join');
  const [code, setCode] = useState<string | null>(null);
  const { content, failed } = useProgramContent(bridge);
  useEffect(() => bridge.onOpen(setTab), [bridge]);
  useEffect(() => void bridge.setLocale(locale), [bridge, locale]);

  if (code) {
    return (
      <div className="card center-card">
        <h2>{t('dm.code.title')}</h2>
        <p className="recovery">{code}</p>
        <p>{t('dm.code.body')}</p>
        <button onClick={() => setCode(null)}>{t('dm.code.done')}</button>
      </div>
    );
  }
  if (!snapshot) return <p className="center">{t('common.loading')}</p>;
  if (snapshot.phase === 'new') return <NewCampaign bridge={bridge} onCreated={setCode} />;
  if (snapshot.phase === 'newer') {
    return (
      <div className="card center-card">
        <LanguagePicker />
        <h2>{t('dm.newer.title')}</h2>
        <p>{t('dm.newer.body')}</p>
      </div>
    );
  }
  if (snapshot.phase === 'damaged') {
    return (
      <div className="card center-card">
        <LanguagePicker />
        <h2>{t('dm.damaged.title')}</h2>
        <p>{t('dm.damaged.body')}</p>
        <Restore bridge={bridge} />
      </div>
    );
  }

  const view = snapshot.view?.kind === 'dm' ? snapshot.view : null;
  if (failed) return <p className="center">{t('content.failed')}</p>;
  if (!view || !content) return <p className="center">{t('common.loading')}</p>;
  const requests = Object.keys(view.state.pending).length;
  const waiting = snapshot.waiting.length;
  const counts: Partial<Record<Tab, number>> = { join: waiting, requests };

  return (
    <ContentContext.Provider value={content}>
      <Shell
        title={snapshot.campaign?.name ?? ''}
        items={TABS.map((id) => ({ id, label: t(`dm.tab.${id}`), count: counts[id], group: GROUPS[id] && t(GROUPS[id]) }))}
        value={tab}
        onChange={setTab}
        banner={error && <p className="banner warning">{error}</p>}
        footer={content.attribution.join(' ')}
      >
        {tab === 'join' && <Players snapshot={snapshot} state={view.state} run={run} refuse={(key) => void bridge.refuse(key)} listenOn={(address) => void bridge.listenOn(address)} trustNetwork={() => void bridge.trustNetwork()} />}
        {tab === 'characters' && <Characters view={view} run={run} />}
        {tab === 'fight' && <FightTab view={view} run={run} />}
        {tab === 'requests' && <Requests state={view.state} run={run} />}
        {tab === 'history' && <HistoryList bridge={bridge} state={view.state} at={view.at} run={run} />}
        {tab === 'permissions' && <Permissions state={view.state} run={run} />}
        {tab === 'backup' && <Backups bridge={bridge} status={snapshot.backup} />}
        {tab === 'settings' && <Settings />}
      </Shell>
    </ContentContext.Provider>
  );
}
