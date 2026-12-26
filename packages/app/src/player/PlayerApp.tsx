import { Inbox } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { bandOf, commandKey, type Character, type CharacterSummary, type DerivedSheet, type PlayerView } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { SaveDialog } from '../shared/Concentration.tsx';
import { ContentContext, useContent } from '../shared/content-context.ts';
import { AccountLink } from './AccountLink.tsx';
import { DueSavesContext } from '../shared/due-saves.ts';
import { about } from '../shared/history-text.ts';
import { commandLabel, droppedText, NOTIFIED, reasonText, type Names } from '../shared/outcome.ts';
import { requestText, type RequestText } from '../shared/request-text.ts';
import { CombatPanel, myTurn, type Fight, type Fighter } from '../shared/Combat.tsx';
import { HealOther, PlayControls, type Send } from '../shared/Play.tsx';
import { Settings } from '../shared/Settings.tsx';
import type { Party } from '../shared/EffectsPanel.tsx';
import { Shell } from '../shared/Shell.tsx';
import { classLine } from '../shared/class-line.ts';
import { Sheet } from '../shared/Sheet.tsx';
import { Stash } from '../shared/Stash.tsx';
import { TurnPanel } from '../shared/TurnPanel.tsx';
import { characterVitals, summaryVitals } from '../shared/vitals.ts';
import { characterResults, journalResults } from '../shared/own-search.ts';
import { conditionTone } from '../shared/state-signs.ts';
import { useTitle } from '../shared/useTitle.ts';
import { NOTHING_LOOKED, SearchWindow } from '../shared/SearchWindow.tsx';
import { Badge, Bar, Btn, EmptyState, PageHeader, Panel, Segmented, type Tone } from '../ui/kit.tsx';
import { Gate, Status } from '../ui/gate.tsx';
import { BAND_TEXT, LIFE_TONE } from '../ui/health.ts';
import { Emblem } from '../ui/mark.tsx';
import { Toasts, type Toast } from '../ui/toasts.tsx';
import { useToasts } from '../ui/useToasts.ts';
import { openDeviceStore, type DeviceStore } from './device-store.ts';
import { History, useDueSaves, useSaves } from './History.tsx';
import { Journal } from './Journal.tsx';
import { useJournalNotices } from './useJournalNotices.ts';
import { parseHash, type Invitation } from './join.ts';
import { CAMPAIGNS_PAGE } from '../route.ts';
import { folderOf } from './page.ts';
import { PlayerSession } from './session.ts';

type Start =
  | { readonly step: 'loading' }
  | { readonly step: 'noLink' }
  | { readonly step: 'badLink' }
  | { readonly step: 'name', readonly invitation: Invitation, readonly known: string }
  | { readonly step: 'session', readonly session: PlayerSession };

const TAB_CHANNEL = 'twentide-tab';

export function PlayerApp() {
  const { t } = useI18n();
  const [start, setStart] = useState<Start>({ step: 'loading' });
  const [store, setStore] = useState<DeviceStore | null>(null);

  const enter = useCallback(async (from: DeviceStore, invitation: Invitation, name: string) => {
    await from.saveInvitation(invitation, name);
    // The secret does not stay in the address bar or the history.
    history.replaceState(null, '', location.pathname);
    setStart({ step: 'session', session: await PlayerSession.open(from, { invitation, name }) });
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const opened = await openDeviceStore(folderOf(location.href));
      if (!active) return;
      setStore(opened);
      const hash = parseHash(location.hash);
      const saved = await opened.invitation();
      if (hash.kind === 'bad') setStart({ step: 'badLink' });
      else if (hash.kind === 'ok') {
        if (saved && saved.invitation.campaign.id === hash.invitation.campaign.id) await enter(opened, hash.invitation, saved.name);
        else setStart({ step: 'name', invitation: hash.invitation, known: saved?.name ?? (await opened.name()) ?? '' });
      } else if (saved) setStart({ step: 'session', session: await PlayerSession.open(opened, saved) });
      else setStart({ step: 'noLink' });
    })();
    return () => {
      active = false;
    };
  }, [enter]);

  /** The table takes this device's key no more: with another it asks the DM as a new device. */
  const askAsNew = async (campaign: string): Promise<void> => {
    await store?.renew(campaign);
    location.reload();
  };

  switch (start.step) {
    case 'loading':
      return <Status>{t('common.loading')}</Status>;
    case 'noLink':
      return folderOf(location.href) === '/' ? <Status>{t('join.noLink')}</Status> : <NoLinkOnServer />;
    case 'badLink':
      return <Status>{t('join.badLink')}</Status>;
    case 'name':
      return <NameForm invitation={start.invitation} known={start.known} onJoin={(name) => store && void enter(store, start.invitation, name)} />;
    case 'session':
      return <Table session={start.session} onRenew={() => void askAsNew(start.session.client.state.campaign)} />;
  }
}

/** On a server a player may have an account, which knows their campaigns. */
function NoLinkOnServer() {
  const { t } = useI18n();
  return (
    <Gate>
      <p>{t('web.join.noLink')}</p>
      <Btn variant="primary" onClick={() => location.assign(CAMPAIGNS_PAGE)}>
        {t('web.campaigns.all')}
      </Btn>
    </Gate>
  );
}

/** `known` is the name given at another table from this address. */
function NameForm({ invitation, known, onJoin }: { readonly invitation: Invitation, readonly known: string, readonly onJoin: (name: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(known);
  return (
    <Gate
      title={t('join.title')}
      onSubmit={() => {
        if (name.trim()) onJoin(name.trim().slice(0, 80));
      }}
    >
      <p>{t('join.campaign', { name: invitation.campaign.name })}</p>
      <label>
        {t('join.yourName')}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
        <span className="text-sm text-muted-foreground">{t('join.yourNameHint')}</span>
      </label>
      <Btn type="submit" variant="primary" disabled={!name.trim()}>
        {t('join.button')}
      </Btn>
    </Gate>
  );
}

/** Keeps one tab per phone on each table. */
function useSingleTab(session: PlayerSession): void {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(`${TAB_CHANNEL}:${folderOf(location.href)}`);
    channel.addEventListener('message', () => session.yieldTab());
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target origin
    channel.postMessage('taken');
    return () => channel.close();
  }, [session]);
}

function Table({ session, onRenew }: { readonly session: PlayerSession, readonly onRenew: () => void }) {
  const { t } = useI18n();
  useSyncExternalStore(session.subscribe, () => session.version);
  useSingleTab(session);
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void session.connect();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [session]);

  const { client, status } = session;
  const retry = (): void => void session.connect();

  if (status === 'elsewhere') {
    return (
      <Gate>
        <p>{t('join.elsewhere')}</p>
        <Btn variant="primary" onClick={() => session.takeTab()}>
          {t('join.continueHere')}
        </Btn>
      </Gate>
    );
  }
  if (status === 'refused' || status === 'expired' || status === 'full' || status === 'wrongTable') {
    return (
      <Gate>
        <p>{t(`join.${status}`)}</p>
        <Btn variant="primary" onClick={retry}>
          {t('common.retry')}
        </Btn>
        {status === 'refused' && (
          <Btn variant="outline" onClick={onRenew}>
            {t('join.askAgain')}
          </Btn>
        )}
      </Gate>
    );
  }
  if (client.admission === 'waiting') {
    return (
      <Gate title={t('wait.title')}>
        <p className="font-mono text-4xl font-bold tracking-[0.3em]">{client.code}</p>
        <p className="text-muted-foreground">{t('wait.code')}</p>
      </Gate>
    );
  }
  const shown = client.shown.view;
  const view = shown?.kind === 'player' ? shown : null;
  return (
    <>
      {status !== 'online' && (
        <p className="connection sticky top-0 z-30 m-0 border-b border-pending/50 bg-popover px-4 py-2 text-center text-sm shadow-md shadow-black/20" role="status">
          {t(bannerOf(session))}
        </p>
      )}
      {!view && <Status>{t('join.connecting')}</Status>}
      {view && session.content && (
        <ContentContext.Provider value={session.content}>
          <Home view={view} session={session} />
        </ContentContext.Provider>
      )}
      {view && !session.content && <Downloading session={session} />}
    </>
  );
}

function bannerOf({ status, paused }: PlayerSession): MessageKey {
  if (status === 'updating') return 'join.updating';
  if (paused) return 'join.paused';
  return status === 'connecting' ? 'join.connecting' : 'join.lost';
}

/** Shown while the campaign's packs are still arriving. */
function Downloading({ session }: { readonly session: PlayerSession }) {
  const { t } = useI18n();
  if (session.contentFailed) return <Status>{t('content.failed')}</Status>;
  const transfers = session.client.packTransfers;
  const parts = transfers.reduce((sum, p) => sum + (p.parts ?? 0), 0);
  const received = transfers.reduce((sum, p) => sum + p.received, 0);
  const percent = parts > 0 ? Math.floor((received / parts) * 100) : 0;
  return <Status>{t('content.downloading', { percent: String(percent) })}</Status>;
}

const isWhole = (c: Character | CharacterSummary): c is Character => 'abilities' in c;

const SECTIONS = ['mine', 'fight', 'party', 'journal', 'requests', 'history', 'settings'] as const;
type Section = (typeof SECTIONS)[number];

/** State that a reload of the page keeps, in this tab. */
function useKept<T extends string | null>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (sessionStorage.getItem(key) as T | null) ?? initial);
  const keep = (next: T): void => {
    setValue(next);
    if (next === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, next);
  };
  return [value, keep];
}

/** Who a refused target is, among the characters and the monsters this phone sees. */
function namesOf(view: PlayerView): Names {
  const combatants = Object.entries(view.combat?.combatants ?? {}).map(([id, c]) => [id, { name: c.kind === 'monster' ? c.name : (view.characters[c.character]?.name ?? c.name ?? '?') }] as const);
  return { characters: view.characters, combatants: Object.fromEntries(combatants) };
}

/** The fight as a player sees it, in the shape the panel shows. */
function fightOf(view: PlayerView, derive: (character: Character) => DerivedSheet | null): Fight | null {
  const combat = view.combat;
  if (!combat) return null;
  const fighters = combat.order.flatMap((id): Fighter[] => {
    const c = combat.combatants[id];
    if (!c) return [];
    if (c.kind === 'monster') return [{ id, name: c.name, initiative: c.initiative, character: null, mine: false, band: c.band, down: c.down, conditions: c.conditions }];
    const known = view.characters[c.character];
    const vitals = known && (isWhole(known) ? characterVitals(known, derive(known)) : summaryVitals(known));
    // Of a character nobody plays, what the fight says of it, as of a monster.
    const seen = known ? {} : { band: c.band, down: c.down, conditions: c.conditions };
    return [{ id, name: known?.name ?? c.name ?? '?', arms: known?.arms, initiative: c.initiative, character: c.character, mine: view.me.characters.includes(c.character), ...seen, ...vitals }];
  });
  return { id: combat.id, round: combat.round, turn: combat.turn, fighters };
}

function Home({ view, session }: { readonly view: PlayerView, readonly session: PlayerSession }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const { toasts, push, dismiss } = useToasts();
  useTitle(view.campaign.name);
  useOutcomes(session, view, push);
  const [kept, setSection] = useKept<Section>('twentide-section', 'mine');
  // A page reloaded by an update may have kept a section that is gone.
  const section = SECTIONS.includes(kept) ? kept : 'mine';
  const unread = useJournalNotices(view, section === 'journal', push, () => setSection('journal'));
  const askDue = useDueSaves(view);
  const [saving, setSaving] = useState<{ readonly character: string, readonly dc: number | undefined } | null>(null);
  useSaves(view, push, dismiss, (character) => void askDue(character).then((dc) => setSaving({ character, dc: dc ?? undefined })));
  const [looked, setLooked] = useState(NOTHING_LOOKED);
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  const own = useMemo(
    () => [...characterResults(content, Object.values(view.characters), locale), ...journalResults(Object.entries(view.journal).map(([id, note]) => ({ id, ...note })), locale)],
    [content, view.characters, view.journal, locale],
  );
  const mine = view.me.characters.flatMap((id) => {
    const c = view.characters[id];
    return c && isWhole(c) ? [c] : [];
  });
  const [picked, setPicked] = useKept<string | null>('twentide-character', null);
  const current = mine.find((c) => c.id === picked) ?? mine[0];
  const others = Object.values(view.characters).filter((c): c is CharacterSummary => !view.me.characters.includes(c.id));
  const send: Send = (type, args) => void session.client.submit(type, args);
  const party: readonly Party[] = [...mine.map((c) => ({ id: c.id, name: c.name, mine: true })), ...others.map((c) => ({ id: c.id, name: c.name, mine: false }))];
  const savingFor = saving === null ? undefined : view.characters[saving.character];
  const saver = saving && savingFor && isWhole(savingFor) ? { character: savingFor, dc: saving.dc } : null;
  const healing = view.campaign.settings.permissions.play?.others;
  const waiting = Object.keys(view.pending).length;
  const fight = fightOf(view, content.derive);
  const turn = fight && myTurn(fight);
  const online = session.accepts;
  const items = [
    { id: 'mine' as const, label: t('player.myCharacters'), short: t('nav.short.mine') },
    ...(fight ? [{ id: 'fight' as const, label: t('fight.title'), count: turn ? 1 : undefined }] : []),
    { id: 'party' as const, label: t('player.others'), short: t('nav.short.party') },
    ...(Object.keys(view.journal).length > 0 ? [{ id: 'journal' as const, label: t('journal.title'), count: unread }] : []),
    { id: 'requests' as const, label: t('player.requests'), short: t('nav.short.requests'), count: waiting },
    { id: 'history' as const, label: t('history.title') },
    { id: 'settings' as const, label: t('common.settings') },
  ];
  /** The row of one of this phone's characters, opened; nothing without the character's sheet. */
  const turnPanel = (fighter: Fighter, close?: () => void): ReactNode => {
    const character = mine.find((c) => c.id === fighter.character);
    const sheet = character && content.derive(character);
    if (!fight || !character || !sheet) return null;
    return <TurnPanel key={`${character.id}:${close === undefined}`} onClose={close} name={character.name} arms={character.arms} initiative={fighter.initiative} character={character} sheet={sheet} send={send} disabled={!online} party={party} combat={fight.id} />;
  };
  return (
    <DueSavesContext.Provider value={askDue}>
    <Shell
      title={view.campaign.name}
      items={items}
      value={section}
      onSearch={openSearch}
      onChange={setSection}
      banner={
        turn &&
        fight &&
        section !== 'fight' && (
          <div className="your-turn mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-primary bg-primary/15 px-4 py-3">
            <strong className="font-serif text-lg">{t('fight.yourTurn', { name: turn.name })}</strong>
            <Btn variant="primary" disabled={!online} onClick={() => send('endMyTurn', { combat: fight.id, from: turn.id })}>
              {t('fight.endMyTurn')}
            </Btn>
          </div>
        )
      }
    >
      {section === 'fight' && fight && <CombatPanel fight={fight} isDm={false} send={send} disabled={!online} turnPanel={turnPanel} />}
      {section === 'fight' && !fight && <Status>{t('fight.over')}</Status>}
      {section === 'mine' && (
        <section>
          {mine.length === 0 && <Status>{t('player.noCharacter')}</Status>}
          {mine.length > 1 && current && <Segmented className="mb-3" label={t('player.myCharacters')} value={current.id} options={mine.map((c) => ({ id: c.id, label: c.name }))} onChange={setPicked} />}
          {current && <OwnCharacter key={current.id} character={current} session={session} experience={view.campaign.settings.advancement === 'experience'} combat={fight?.id ?? null} waiting={view.pending} party={party} />}
        </section>
      )}
      {section === 'party' && (
        <section className="flex flex-col gap-4">
          <PageHeader title={t('player.others')} />
          <div className="grid gap-4 md:grid-cols-2">
            {others.map((c) => (
              <Panel className="flex flex-col gap-3 p-4" key={c.id}>
                <div className="flex items-center gap-3">
                  <Emblem arms={c.arms} at="card" />
                  <div className="min-w-0">
                    <h3 className="m-0 font-serif text-xl font-semibold">{c.name}</h3>
                    <p className="m-0 text-sm text-muted-foreground">
                      {nameOf(c.species, locale)} · {classLine(content, c.classes, locale)}
                    </p>
                  </div>
                </div>
                {c.hp && (
                  <div className="flex flex-col gap-1">
                    <span className="flex justify-between text-sm font-semibold">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={BAND_TEXT[bandOf(c.hp.current, c.hp.max)]}>{t('party.hp', { current: c.hp.current, max: c.hp.max })}</span>
                        {c.hp.temp > 0 && <span className="text-muted-foreground">{t('party.temp', { n: c.hp.temp })}</span>}
                        {c.life && <Badge tone={LIFE_TONE[c.life]}>{t(`death.${c.life}`)}</Badge>}
                      </span>
                      {c.ac !== undefined && (
                        <span className="text-muted-foreground">
                          {t('sheet.ac')} {c.ac}
                        </span>
                      )}
                    </span>
                    <Bar value={c.hp.current} max={c.hp.max} temp={c.hp.temp} />
                  </div>
                )}
                {(c.conditions?.length ?? 0) + (c.effects?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {c.conditions?.map((id) => (
                      <Badge key={id} tone={conditionTone(id)}>
                        {nameOf(id, locale)}
                      </Badge>
                    ))}
                    {c.effects?.map((e, i) => (
                      <Badge key={i}>
                        {e.name ?? (e.entry === null ? '' : nameOf(e.entry, locale))}
                      </Badge>
                    ))}
                  </div>
                )}
                {healing !== 'no' && !(c.hp && c.hp.current >= c.hp.max) && <HealOther character={c.id} name={c.name} send={send} asks={healing === 'approval'} disabled={!online} />}
              </Panel>
            ))}
          </div>
          <Stash stash={view.stash} party={party} send={send} disabled={!online} />
        </section>
      )}
      {section === 'journal' && <Journal journal={view.journal} />}
      {section === 'requests' && <Requests session={session} view={view} />}
      {section === 'history' && <History view={view} session={session} />}
      {section === 'settings' && <Settings>{folderOf(location.href) !== '/' && <AccountLink />}</Settings>}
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
        if (view.me.characters.includes(id)) setPicked(id);
        setSection(view.me.characters.includes(id) ? 'mine' : 'party');
      }}
    />
    <Toasts toasts={toasts} onDismiss={dismiss} />
    {saver && <SaveDialog character={saver.character} dc={saver.dc} send={send} disabled={!online} onClose={() => setSaving(null)} />}
    </DueSavesContext.Provider>
  );
}

function OwnCharacter({ character, session, party, combat, waiting, experience }: { readonly character: Character, readonly session: PlayerSession, readonly experience: boolean, readonly party: readonly Party[], readonly combat: string | null, readonly waiting: PlayerView['pending'] }) {
  const { derive } = useContent();
  const online = session.accepts;
  const sheet = derive(character);
  const send: Send = (type, args) => void session.client.submit(type, args);
  return (
    <div>
      <Sheet
        character={character}
        sheet={sheet}
        send={send}
        disabled={!online}
        editing="text"
        experience={experience}
        party={party}
        waiting={Object.values(waiting)}
        combat={combat}
        play={sheet && <PlayControls character={character} sheet={sheet} disabled={!online} send={send} />}
      />
    </div>
  );
}

const SHOWN_REQUESTS = 5;

type Outcome = 'sent' | 'accepted' | 'rejected' | 'pending' | 'dropped';
type Sent = PlayerSession['client']['state']['outbox'][number];

const TONE_OF: Readonly<Record<Outcome, Tone>> = { sent: 'neutral', accepted: 'success', rejected: 'error', pending: 'pending', dropped: 'error' };

const statusOf = (e: Sent): Outcome => (e.dropped ? 'dropped' : (e.result?.status ?? 'sent'));

/** A toast when the table answers one of this phone's commands; what was answered before the page opened says nothing. */
function useOutcomes(session: PlayerSession, view: PlayerView, push: (toast: Toast) => void): void {
  const { t, locale } = useI18n();
  const content = useContent();
  const names = namesOf(view);
  const asked = useAskedText(view);
  const seen = useRef<ReadonlyMap<string, Outcome> | null>(null);
  const outbox = session.client.state.outbox;
  useEffect(() => {
    const before = seen.current;
    seen.current = new Map(outbox.map((e) => [e.command.id.nonce, statusOf(e)]));
    if (!before) return;
    for (const e of outbox) {
      const status = statusOf(e);
      if (status === 'sent' || before.get(e.command.id.nonce) === status) continue;
      // What was accepted shows on the sheet itself; what takes or gives much is also offered back.
      if (status === 'accepted') {
        if (!NOTIFIED.has(e.command.type)) continue;
        const command = commandKey(e.command);
        push({ id: e.command.id.nonce, text: commandLabel(t, e.command.type), detail: about(t, content, view, e.command.args, locale), undo: () => void session.client.submit('undo', { command }) });
        continue;
      }
      const reason = e.result?.reasons?.[0]?.code;
      const { title, detail } = asked(e.command, status === 'pending');
      // The DM said no: nothing is left to do, and it stays among the requests.
      const denied = status === 'rejected' && reason === 'denied';
      const what = title ?? commandLabel(t, e.command.type);
      // The words of the DM alone, if any: the title has said the rest.
      const words = denied ? e.result?.reasons?.[0]?.params?.['text'] : undefined;
      const why = status === 'rejected' && reason ? reasonText(t, reason, e.result?.reasons?.[0]?.params, names) : (droppedText(t, e.dropped) ?? t(`status.${status}`));
      push({
        id: e.command.id.nonce,
        tone: status === 'pending' ? 'pending' : 'error',
        text: denied ? t('status.deniedTitle') : what,
        ...(denied && { stays: false }),
        detail: denied ? [what, typeof words === 'string' && t('requests.dmWrote', { note: words })].filter(Boolean).join(' · ') : [detail, why].filter(Boolean).join(' · '),
      });
    }
  });
}

/** What one of this phone's commands asks; `open` while the table has not decided it. */
function useAskedText(view: PlayerView): (command: Sent['command'], open: boolean) => RequestText {
  const { t, locale } = useI18n();
  const content = useContent();
  return (command, open) => {
    const c = typeof command.args['character'] === 'string' ? view.characters[command.args['character']] : undefined;
    return requestText(t, content, view, command, locale, { open, character: c && isWhole(c) ? c : undefined, by: null });
  };
}

/** The last commands of this phone and what became of them. */
function Requests({ session, view }: { readonly session: PlayerSession, readonly view: PlayerView }) {
  const { t } = useI18n();
  const names = namesOf(view);
  const asked = useAskedText(view);
  const entries = session.client.state.outbox.slice(-SHOWN_REQUESTS).toReversed();
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title={t('player.requests')} />
      {entries.length === 0 ? (
        <EmptyState icon={<Inbox className="size-8" aria-hidden />} title={t('player.noRequests')} text="" />
      ) : (
        <Panel>
          <ul className="m-0 list-none p-0">
            {entries.map((e) => {
              const status = statusOf(e);
              const { title, detail } = asked(e.command, status === 'sent' || status === 'pending');
              return (
                <li key={e.command.id.nonce} className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium wrap-break-word">{title ?? commandLabel(t, e.command.type)}</span>
                    {detail && <span className="block text-sm wrap-break-word text-muted-foreground">{detail}</span>}
                    {status === 'rejected' && e.result?.reasons?.map((r) => (
                      <span className="block text-sm text-muted-foreground" key={r.code}>
                        {reasonText(t, r.code, r.params, names)}
                      </span>
                    ))}
                    {status === 'dropped' && <span className="block text-sm text-muted-foreground">{droppedText(t, e.dropped)}</span>}
                  </span>
                  <Badge tone={TONE_OF[status]}>{t(`status.${status}`)}</Badge>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </section>
  );
}
