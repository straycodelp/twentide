import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notesOf } from '@twentide/core';
import type { DeskBridge } from '@twentide/server/bridge';
import { loadContent, type Content } from '../content.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ContentContext } from '../shared/content-context.ts';
import { DueSavesContext, dueSaves, type AskDue } from '../shared/due-saves.ts';
import type { Draft } from '../shared/journal.ts';
import { LanguagePicker } from '../shared/LanguagePicker.tsx';
import { characterResults, journalResults } from '../shared/own-search.ts';
import { NOTHING_LOOKED, SearchWindow } from '../shared/SearchWindow.tsx';
import { Settings } from '../shared/Settings.tsx';
import { Shell } from '../shared/Shell.tsx';
import { Gate, Status } from '../ui/gate.tsx';
import { Btn, Panel, Warning } from '../ui/kit.tsx';
import { Toasts } from '../ui/toasts.tsx';
import { AllCampaigns, SignedIn } from '../service/AccountRows.tsx';
import { useTitle } from '../shared/useTitle.ts';
import { HistoryList, Requests } from './Activity.tsx';
import { Restore } from './Backups.tsx';
import { MovedCampaign } from './MovedCampaign.tsx';
import { CampaignSettings } from './CampaignSettings.tsx';
import { Characters } from './Characters.tsx';
import { Encounters } from './Encounters.tsx';
import { Journal } from './Journal.tsx';
import { useDesk } from './desk.ts';
import type { ServerDesk } from './ServerDesk.ts';
import { FightTab } from './Fight.tsx';
import { Players } from './JoinPanel.tsx';

const TABS = ['join', 'requests', 'fight', 'characters', 'encounters', 'journal', 'history', 'campaign', 'settings'] as const;
type Tab = (typeof TABS)[number];

const SHORT: Readonly<Partial<Record<Tab, MessageKey>>> = { campaign: 'nav.short.campaign', settings: 'nav.short.settings' };
/** What a narrow window keeps in reach: the fight, the characters, then who is joining. */
const RANK: Readonly<Partial<Record<Tab, number>>> = { fight: 0, characters: 1, join: 2 };

/** The tab that starts each group of the menu. */
const GROUPS: Readonly<Partial<Record<Tab, MessageKey>>> = { join: 'nav.session', characters: 'nav.prepare', journal: 'nav.world', campaign: 'nav.settings' };

function NewCampaign({ bridge, onRestored }: { readonly bridge: DeskBridge, readonly onRestored: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [dmName, setDmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await bridge.create({ name, dmName });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  return (
    <Gate title={t('dm.new.title')} onSubmit={() => void create()}>
      <div className="flex justify-center">
        <LanguagePicker />
      </div>
      <label>
        {t('dm.new.campaignName')}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label>
        {t('dm.new.dmName')}
        <input value={dmName} maxLength={80} onChange={(e) => setDmName(e.target.value)} />
      </label>
      {error && <Warning className="text-left">{error}</Warning>}
      <Btn type="submit" variant="primary" disabled={busy || !name.trim() || !dmName.trim()}>
        {t('dm.new.create')}
      </Btn>
      <div className="border-t border-border pt-4">
        <Restore bridge={bridge} onRestored={onRestored} />
      </div>
    </Gate>
  );
}

/** The packs in effect once a table is open, loaded again when they change; `failed` when they cannot be. */
function useProgramContent(bridge: DeskBridge, packs: string | null): { readonly content: Content | null, readonly failed: boolean } {
  const [state, setState] = useState<{ content: Content | null, failed: boolean }>({ content: null, failed: false });
  useEffect(() => {
    if (packs === null) return undefined;
    let active = true;
    void bridge
      .packs()
      .then((files) => active && setState({ content: loadContent(files), failed: false }))
      .catch(() => active && setState({ content: null, failed: true }));
    return () => {
      active = false;
    };
  }, [bridge, packs]);
  return state;
}

/** `server`: the campaign is on a server, where nothing of a PC can be asked. */
export function DmApp({ bridge, server }: { readonly bridge: DeskBridge, readonly server?: ServerDesk }) {
  const { t, locale } = useI18n();
  const { snapshot, run, toasts, push, dismiss } = useDesk(bridge);
  const [restored, setRestored] = useState(false);
  const [tab, setTab] = useState<Tab>('join');
  const [visit, setVisit] = useState(0);
  const [looked, setLooked] = useState(NOTHING_LOOKED);
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  const [character, setCharacter] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const { content, failed } = useProgramContent(bridge, snapshot?.phase === 'open' ? snapshot.packs.map((p) => p.hash).join(' ') : null);
  const askDue = useCallback<AskDue>(
    async (character) => {
      try {
        return dueSaves(await bridge.history(), character)[0]?.dc ?? null;
      } catch (failure) {
        // The DC can still be typed.
        console.warn(failure);
        return null;
      }
    },
    [bridge],
  );
  useEffect(() => bridge.onOpen(setTab), [bridge]);
  useTitle(snapshot?.campaign?.name);
  // A campaign restored under new keys has a new id, and its players are waiting for the QR.
  const campaign = snapshot?.campaign?.id;
  const shown = useRef(campaign);
  useEffect(() => {
    if (shown.current !== undefined && campaign !== undefined && shown.current !== campaign) {
      setTab('join');
      setDraft(null);
    }
    shown.current = campaign ?? shown.current;
  }, [campaign]);
  useEffect(() => void bridge.setLocale(locale), [bridge, locale]);
  // The folder of automatic backups belongs to the PC, not to the campaign: a restore here leaves it unset.
  const backupsOff = !server && snapshot?.campaign != null && snapshot.backup.folder === null;
  useEffect(() => {
    if (!restored || !backupsOff) return;
    setRestored(false);
    push({ id: 'backups-off', text: t('dm.backup.offAfterRestore'), tone: 'pending', stays: true, action: { label: t('dm.backup.choose'), run: () => void bridge.chooseBackupFolder().catch((failure: unknown) => console.warn(failure)) } });
  }, [restored, backupsOff, push, t, bridge]);
  useEffect(() => {
    if (!backupsOff) dismiss('backups-off');
  }, [backupsOff, dismiss]);

  const state = snapshot?.view?.kind === 'dm' ? snapshot.view.state : null;
  const own = useMemo(
    () => (state === null || content === null ? [] : [...characterResults(content, Object.values(state.characters).filter((c) => !c.archived), locale), ...journalResults(notesOf(state), locale)]),
    [state, content, locale],
  );

  if (!snapshot) return <Status>{t('common.loading')}</Status>;
  // A server makes a campaign with its table: one that has none lost its data.
  if (snapshot.phase === 'new' && !server) return <NewCampaign bridge={bridge} onRestored={() => setRestored(true)} />;
  if (snapshot.moved) return <MovedCampaign bridge={bridge} moved={snapshot.moved} onRestored={() => setRestored(true)} />;
  if (snapshot.phase === 'newer') {
    return (
      <Gate title={t('dm.newer.title')}>
        <LanguagePicker />
        <p>{t('dm.newer.body')}</p>
      </Gate>
    );
  }
  if (snapshot.phase === 'failed') {
    return (
      <Gate title={t('dm.failed.title')}>
        <LanguagePicker />
        <p>{t(server ? 'web.dm.failedBody' : 'dm.failed.body')}</p>
        <p className="m-0 text-sm break-all text-muted-foreground">{snapshot.failure?.detail}</p>
        {snapshot.failure?.folder != null && <p className="m-0 text-sm break-all text-muted-foreground">{t('dm.failed.folder', { folder: snapshot.failure.folder })}</p>}
        <Btn variant="primary" onClick={() => void bridge.retry().catch((failure: unknown) => console.warn(failure))}>
          {t('dm.failed.retry')}
        </Btn>
        <Restore bridge={bridge} server={server !== undefined} onRestored={() => setRestored(true)} />
      </Gate>
    );
  }
  if (snapshot.phase === 'damaged' || snapshot.phase === 'new') {
    return (
      <Gate title={t('dm.damaged.title')}>
        <LanguagePicker />
        <p>{t(server ? 'web.dm.damagedBody' : 'dm.damaged.body')}</p>
        <Restore bridge={bridge} server={server !== undefined} onRestored={() => setRestored(true)} />
      </Gate>
    );
  }

  const view = snapshot.view?.kind === 'dm' ? snapshot.view : null;
  if (failed) return <Status>{t('content.failed')}</Status>;
  if (!view || !content) return <Status>{t('common.loading')}</Status>;
  const requests = Object.keys(view.state.pending).length;
  const waiting = snapshot.waiting.length;
  const counts: Partial<Record<Tab, number>> = { join: waiting, requests };

  return (
    <ContentContext.Provider value={content}>
    <DueSavesContext.Provider value={askDue}>
      <Shell
        title={snapshot.campaign?.name ?? ''}
        items={TABS.map((id) => ({ id, label: t(`dm.tab.${id}`), short: SHORT[id] && t(SHORT[id]), rank: RANK[id], count: counts[id], group: GROUPS[id] && t(GROUPS[id]) }))}
        value={tab}
        onSearch={openSearch}
        above={server && <AllCampaigns />}
        below={server && <SignedIn email={server.email} />}
        onChange={(next) => {
          setCharacter(null);
          // The section already open, chosen again, goes back to its start.
          if (next === tab) setVisit(visit + 1);
          setTab(next);
        }}
      >
        {snapshot.readOnly && <Warning className="mb-4">{t(`web.dm.readOnly.${snapshot.readOnly}`)}</Warning>}
        <Fragment key={visit}>
          {tab === 'join' && <Players bridge={bridge} snapshot={snapshot} state={view.state} run={run} refuse={(key) => void bridge.refuse(key)} listenOn={(address) => void bridge.listenOn(address)} trustNetwork={() => void bridge.trustNetwork()} server={server} />}
          {tab === 'characters' && <Characters view={view} run={run} picked={character} onPick={setCharacter} />}
          {tab === 'encounters' && <Encounters view={view} run={run} onFight={() => setTab('fight')} />}
          {tab === 'fight' && <FightTab view={view} run={run} removed={() => bridge.removedMonsters()} />}
          {tab === 'journal' && <Journal view={view} run={run} draft={draft} onDraft={setDraft} />}
          {tab === 'requests' && <Requests state={view.state} run={run} />}
          {tab === 'history' && <HistoryList bridge={bridge} state={view.state} at={view.at} run={run} />}
          {tab === 'campaign' && <CampaignSettings name={snapshot.campaign?.name ?? ''} state={view.state} run={run} bridge={bridge} backup={snapshot.backup} packs={snapshot.packs} unreadable={snapshot.unreadablePacks} skipped={snapshot.skippedContent} server={server !== undefined} readOnly={snapshot.readOnly} />}
          {tab === 'settings' && (
            <Settings>
              {/* A narrow window has no side menu to keep these in. */}
              {server && (
                <Panel className="side-narrow flex-col gap-1 p-2">
                  <AllCampaigns />
                  <SignedIn email={server.email} />
                </Panel>
              )}
            </Settings>
          )}
        </Fragment>
      </Shell>
      <SearchWindow
        open={searching}
        onOpen={openSearch}
        onClose={() => setSearching(false)}
        looked={looked}
        onChange={setLooked}
        own={own}
        onCharacter={(id) => {
          setSearching(false);
          setCharacter(id);
          setTab('characters');
        }}
      />
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </DueSavesContext.Provider>
    </ContentContext.Provider>
  );
}
