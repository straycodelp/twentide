import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Character, CharacterSummary, PlayerView } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ContentContext, useContent } from '../shared/content-context.ts';
import { commandLabel, reasonText } from '../shared/outcome.ts';
import { CombatPanel, myTurn, type Fight, type Fighter } from '../shared/Combat.tsx';
import { HealOther, PlayControls, type Send } from '../shared/Play.tsx';
import { Settings } from '../shared/Settings.tsx';
import type { Party } from '../shared/EffectsPanel.tsx';
import { Shell } from '../shared/Shell.tsx';
import { classLine, Sheet, Tile } from '../shared/Sheet.tsx';
import { openDeviceStore, type DeviceStore } from './device-store.ts';
import { parseHash, type Invitation } from './join.ts';
import { PlayerSession } from './session.ts';

type Start =
  | { readonly step: 'loading' }
  | { readonly step: 'noLink' }
  | { readonly step: 'badLink' }
  | { readonly step: 'name', readonly invitation: Invitation }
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
      const opened = await openDeviceStore();
      if (!active) return;
      setStore(opened);
      const hash = parseHash(location.hash);
      const saved = await opened.invitation();
      if (hash.kind === 'bad') setStart({ step: 'badLink' });
      else if (hash.kind === 'ok') {
        if (saved && saved.invitation.campaign.id === hash.invitation.campaign.id) await enter(opened, hash.invitation, saved.name);
        else setStart({ step: 'name', invitation: hash.invitation });
      } else if (saved) setStart({ step: 'session', session: await PlayerSession.open(opened, saved) });
      else setStart({ step: 'noLink' });
    })();
    return () => {
      active = false;
    };
  }, [enter]);

  switch (start.step) {
    case 'loading':
      return <p className="center">{t('common.loading')}</p>;
    case 'noLink':
      return <p className="center">{t('join.noLink')}</p>;
    case 'badLink':
      return <p className="center">{t('join.badLink')}</p>;
    case 'name':
      return <NameForm invitation={start.invitation} onJoin={(name) => store && void enter(store, start.invitation, name)} />;
    case 'session':
      return <Table session={start.session} />;
  }
}

function NameForm({ invitation, onJoin }: { readonly invitation: Invitation, readonly onJoin: (name: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  return (
    <form
      className="card center-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onJoin(name.trim().slice(0, 80));
      }}
    >
      <h2>{t('join.title')}</h2>
      <p>{t('join.campaign', { name: invitation.campaign.name })}</p>
      <label>
        {t('join.yourName')}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
        <span className="muted small">{t('join.yourNameHint')}</span>
      </label>
      <button type="submit" disabled={!name.trim()}>
        {t('join.button')}
      </button>
    </form>
  );
}

/** Keeps one tab per phone on each table. */
function useSingleTab(session: PlayerSession): void {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(TAB_CHANNEL);
    channel.addEventListener('message', () => session.yieldTab());
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target origin
    channel.postMessage('taken');
    return () => channel.close();
  }, [session]);
}

function Table({ session }: { readonly session: PlayerSession }) {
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
      <div className="card center-card">
        <p>{t('join.elsewhere')}</p>
        <button onClick={() => session.takeTab()}>{t('join.continueHere')}</button>
      </div>
    );
  }
  if (status === 'refused' || status === 'expired' || status === 'wrongTable') {
    return (
      <div className="card center-card">
        <p>{t(`join.${status}`)}</p>
        <button onClick={retry}>{t('common.retry')}</button>
      </div>
    );
  }
  if (client.admission === 'waiting') {
    return (
      <div className="card center-card">
        <h2>{t('wait.title')}</h2>
        <p className="code">{client.code}</p>
        <p>{t('wait.code')}</p>
      </div>
    );
  }
  const shown = client.shown.view;
  const view = shown?.kind === 'player' ? shown : null;
  return (
    <>
      {status !== 'online' && <p className="banner">{t(bannerOf(session))}</p>}
      {!view && <p className="center">{t('join.connecting')}</p>}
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
  if (session.contentFailed) return <p className="center">{t('content.failed')}</p>;
  const transfers = session.client.packTransfers;
  const parts = transfers.reduce((sum, p) => sum + (p.parts ?? 0), 0);
  const received = transfers.reduce((sum, p) => sum + p.received, 0);
  const percent = parts > 0 ? Math.floor((received / parts) * 100) : 0;
  return <p className="center">{t('content.downloading', { percent: String(percent) })}</p>;
}

const isWhole = (c: Character | CharacterSummary): c is Character => 'abilities' in c;

type Section = 'mine' | 'fight' | 'party' | 'requests' | 'settings';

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

/** The fight as a player sees it, in the shape the panel shows. */
function fightOf(view: PlayerView): Fight | null {
  const combat = view.combat;
  if (!combat) return null;
  const fighters = combat.order.flatMap((id): Fighter[] => {
    const c = combat.combatants[id];
    if (!c) return [];
    if (c.kind === 'monster') return [{ id, name: c.name, initiative: c.initiative, character: null, mine: false }];
    return [{ id, name: view.characters[c.character]?.name ?? '?', initiative: c.initiative, character: c.character, mine: view.me.characters.includes(c.character) }];
  });
  return { id: combat.id, round: combat.round, turn: combat.turn, fighters };
}

function Home({ view, session }: { readonly view: PlayerView, readonly session: PlayerSession }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf, attribution } = content;
  const [section, setSection] = useKept<Section>('twentide-section', 'mine');
  const mine = view.me.characters.flatMap((id) => {
    const c = view.characters[id];
    return c && isWhole(c) ? [c] : [];
  });
  const [picked, setPicked] = useKept<string | null>('twentide-character', null);
  const current = mine.find((c) => c.id === picked) ?? mine[0];
  const others = Object.values(view.characters).filter((c): c is CharacterSummary => !view.me.characters.includes(c.id));
  const send: Send = (type, args) => void session.client.submit(type, args);
  const healing = view.campaign.settings.permissions.play?.others;
  const waiting = Object.keys(view.pending).length;
  const fight = fightOf(view);
  const turn = fight && myTurn(fight);
  const online = session.accepts;
  const items = [
    { id: 'mine' as const, label: t('player.myCharacters') },
    ...(fight ? [{ id: 'fight' as const, label: t('fight.title'), count: turn ? 1 : undefined }] : []),
    ...(others.length > 0 ? [{ id: 'party' as const, label: t('player.others') }] : []),
    { id: 'requests' as const, label: t('player.requests'), count: waiting },
    { id: 'settings' as const, label: t('common.settings') },
  ];
  return (
    <Shell
      title={view.campaign.name}
      items={items}
      value={section}
      onChange={setSection}
      footer={attribution.join(' ')}
      banner={
        turn &&
        fight &&
        section !== 'fight' && (
          <div className="banner your-turn">
            <strong>{t('fight.yourTurn', { name: turn.name })}</strong>
            <button type="button" disabled={!online} onClick={() => send('endMyTurn', { combat: fight.id, from: turn.id })}>
              {t('fight.endMyTurn')}
            </button>
          </div>
        )
      }
    >
      {section === 'fight' && fight && <CombatPanel fight={fight} isDm={false} send={send} disabled={!online} />}
      {section === 'fight' && !fight && <p className="muted">{t('fight.over')}</p>}
      {section === 'mine' && (
        <section>
          {mine.length === 0 && <p className="muted">{t('player.noCharacter')}</p>}
          {mine.length > 1 && (
            <div className="row">
              {mine.map((c) => (
                <button key={c.id} className={c.id === current?.id ? '' : 'secondary'} onClick={() => setPicked(c.id)}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
          {current && <OwnCharacter key={current.id} character={current} session={session} combat={fight?.id ?? null} party={[...mine.map((c) => ({ id: c.id, name: c.name, mine: true })), ...others.map((c) => ({ id: c.id, name: c.name, mine: false }))]} />}
        </section>
      )}
      {section === 'party' && (
        <section>
          <h2>{t('player.others')}</h2>
          {others.map((c) => (
            <div className="card" key={c.id}>
              <h3>{c.name}</h3>
              <p className="muted">
                {nameOf(c.species, locale)} · {classLine(content, c.classes, locale)}
              </p>
              {c.hp && (
                <div className="stats">
                  <Tile label={t('sheet.hp')} value={`${c.hp.current} / ${c.hp.max}`} />
                  {c.ac !== undefined && <Tile label={t('sheet.ac')} value={c.ac} />}
                </div>
              )}
              {c.conditions && c.conditions.length > 0 && <p className="muted small">{c.conditions.map((id) => nameOf(id, locale)).join(' · ')}</p>}
              {c.effects && c.effects.length > 0 && (
                <p className="muted small">{c.effects.map((e) => (e.name ?? (e.entry === null ? '' : nameOf(e.entry, locale)))).join(' · ')}</p>
              )}
              {healing !== 'no' && <HealOther character={c.id} send={send} asks={healing === 'approval'} disabled={!online} />}
            </div>
          ))}
        </section>
      )}
      {section === 'requests' && <Requests session={session} />}
      {section === 'settings' && <Settings />}
    </Shell>
  );
}

function OwnCharacter({ character, session, party, combat }: { readonly character: Character, readonly session: PlayerSession, readonly party: readonly Party[], readonly combat: string | null }) {
  const { t, locale } = useI18n();
  const { derive, idsOfKind, nameOf } = useContent();
  const [cls, setCls] = useState(character.classes[0]?.class ?? '');
  const online = session.accepts;
  const sheet = derive(character);
  const send: Send = (type, args) => void session.client.submit(type, args);
  return (
    <div className="card">
      <Sheet
        character={character}
        sheet={sheet}
        send={send}
        disabled={!online}
        editing="text"
        party={party}
        combat={combat}
        play={sheet && <PlayControls character={character} sheet={sheet} disabled={!online} send={send} />}
        manage={
          <div className="row">
            <select value={cls} onChange={(e) => setCls(e.target.value)}>
              {idsOfKind('class').map((id) => (
                <option key={id} value={id}>
                  {nameOf(id, locale)}
                </option>
              ))}
            </select>
            <button onClick={() => send('gainLevel', { character: character.id, class: cls })} disabled={!online}>
              {t('player.askLevel')}
            </button>
          </div>
        }
      />
    </div>
  );
}

const SHOWN_REQUESTS = 5;

/** The last commands of this phone and what became of them. */
function Requests({ session }: { readonly session: PlayerSession }) {
  const { t } = useI18n();
  const entries = session.client.state.outbox.slice(-SHOWN_REQUESTS).toReversed();
  return (
    <section>
      <h2>{t('player.requests')}</h2>
      {entries.length === 0 && <p className="muted">{t('player.noRequests')}</p>}
      <ul className="list">
        {entries.map((e) => {
          const status = e.dropped ? 'dropped' : (e.result?.status ?? 'sent');
          return (
            <li key={e.command.id.nonce}>
              <span>{commandLabel(t, e.command.type)}</span>
              <span className={`badge ${status}`}>{t(`status.${status}`)}</span>
              {e.result?.reasons?.map((r) => (
                <span className="muted small" key={r.code}>
                  {reasonText(t, r.code)}
                </span>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
