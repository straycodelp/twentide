import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import type { DeskBridge, DeskSnapshot } from '@twentide/server/bridge';
import type { CampaignState } from '@twentide/core';
import { personId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { Badge, Btn, PageHeader, Panel, PanelHeader, Switch, Warning } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { Devices } from './Devices.tsx';
import { InviteLink } from './InviteLink.tsx';
import { likelyPlayer } from './likely-player.ts';
import { PlayerCharacters } from './PlayerCharacters.tsx';
import { QrImage } from './QrImage.tsx';
import type { ServerDesk } from './ServerDesk.ts';
import { FIELD } from '../ui/field.ts';

const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';

/** The QR of the address the table listens on; choosing another moves the table there. */
export function JoinPanel({ joinUrls, listenOn }: { readonly joinUrls: readonly string[], readonly listenOn: (address: string) => void }) {
  const { t } = useI18n();
  const url = joinUrls[0];
  if (!url) return <Warning>{t('dm.join.noNetwork')}</Warning>;
  return (
    <Panel className="flex flex-col items-center gap-3 p-5">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('dm.join.title')}</h3>
      <p className="m-0 max-w-xs text-center text-sm text-muted-foreground">{t('dm.join.hint')}</p>
      <QrImage url={url} />
      {joinUrls.length > 1 && (
        <label className={`${LABEL} w-full`}>
          {t('dm.join.address')}
          <select className={FIELD} value={new URL(url).hostname} onChange={(e) => listenOn(e.target.value)}>
            {joinUrls.map((u) => (
              <option key={u} value={new URL(u).hostname}>
                {new URL(u).host}
              </option>
            ))}
          </select>
        </label>
      )}
      <details className="help w-full text-sm">
        <summary className="cursor-pointer font-medium">{t('dm.join.help.title')}</summary>
        <ul className="mt-2 mb-0 flex flex-col gap-1 pl-5 text-muted-foreground">
          <li>{t('dm.join.help.network')}</li>
          <li>{t('dm.join.help.vpn')}</li>
          <li>{t('dm.join.help.firewall')}</li>
        </ul>
      </details>
    </Panel>
  );
}

const NEW = 'new';

function Request({ request, state, run, refuse }: {
  readonly request: DeskSnapshot['waiting'][number]
  readonly state: CampaignState
  readonly run: Run
  readonly refuse: (key: string) => void
}) {
  const { t } = useI18n();
  const players = Object.entries(state.members).filter(([, m]) => m.role === 'player');
  const [person, setPerson] = useState(() => likelyPlayer(state, request.name) ?? NEW);
  const [name, setName] = useState(request.name);
  const [character, setCharacter] = useState('');
  // Those nobody plays; taking one from another player is done in the list of members.
  const free = Object.values(state.characters).filter((c) => !c.archived && c.owner === null && !c.npc);
  // The one picked may have been given to somebody else meanwhile.
  const chosen = free.some((c) => c.id === character) ? character : '';
  const [busy, setBusy] = useState(false);
  const admit = async (): Promise<void> => {
    setBusy(true);
    let id = person;
    if (person === NEW) {
      id = personId();
      if (!(await run('addMember', { person: id, name: name.trim() }))) return setBusy(false);
    }
    // Before admitting, so that the phone opens on the character. A refusal is said, and the player enters all the same.
    if (chosen) await run('assignCharacter', { character: chosen, person: id });
    if (!(await run('admitDevice', { device: request.key, person: id }))) setBusy(false);
  };
  return (
    <li className="flex flex-col gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-3">
        <Smartphone className="size-5 text-pending" aria-hidden />
        <h4 className="m-0 min-w-0 flex-1 text-base font-medium">{request.name || t('common.unknown')}</h4>
        <span className="code font-mono text-2xl font-bold tracking-widest">{request.code}</span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          {t('dm.members.player')}
          <select className={FIELD} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value={NEW}>{t('dm.waiting.newPlayer')}</option>
            {players.map(([id, m]) => (
              <option key={id} value={id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {person === NEW && (
          <label className={LABEL}>
            {t('dm.waiting.playerName')}
            <input className={FIELD} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        {free.length > 0 && (
          <label className={LABEL}>
            {t('dm.waiting.character')}
            <select className={FIELD} value={chosen} onChange={(e) => setCharacter(e.target.value)}>
              <option value="">{t('common.none')}</option>
              {free.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Btn variant="success" disabled={busy || (person === NEW && !name.trim())} onClick={() => void admit()}>
          {t('dm.waiting.admit')}
        </Btn>
        <Btn variant="outline" onClick={() => refuse(request.key)}>
          {t('dm.waiting.refuse')}
        </Btn>
      </div>
    </li>
  );
}

/** Whether a player signed in to their account enters from a new device without being admitted again. */
function KnownDevices({ server }: { readonly server: ServerDesk }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const change = async (admit: boolean): Promise<void> => {
    setFailed(false);
    try {
      await server.admitKnown(admit);
    } catch (failure) {
      console.warn(failure);
      setFailed(true);
    }
  };
  return (
    <Panel className="p-4">
      <Switch checked={server.admitsKnown} onChange={(admit) => void change(admit)} label={t('web.known.label')} description={t('web.known.hint')} />
      {failed && <Warning className="mt-3">{t('web.problem.failed')}</Warning>}
    </Panel>
  );
}

export function Players({ bridge, snapshot, state, run, refuse, listenOn, trustNetwork, server }: {
  readonly bridge: DeskBridge
  readonly snapshot: DeskSnapshot
  readonly state: CampaignState
  readonly run: Run
  readonly refuse: (key: string) => void
  readonly listenOn: (address: string) => void
  readonly trustNetwork: () => void
  readonly server?: ServerDesk | undefined
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('dm.tab.join')} />
      {snapshot.publicNetwork && (
        <Warning className="items-center">
          <span className="flex flex-wrap items-center justify-between gap-2">
            {t('dm.publicNetwork')}
            <Btn size="sm" variant="outline" onClick={trustNetwork}>
              {t('dm.trustNetwork')}
            </Btn>
          </span>
        </Warning>
      )}
      {snapshot.alerts.suspicious && <Warning>{t('dm.suspicious')}</Warning>}
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        {server ? (
          <div className="flex flex-col gap-4">
            <InviteLink url={snapshot.joinUrls[0]} onRenew={() => server.newInvitation()} />
            <KnownDevices server={server} />
          </div>
        ) : <JoinPanel joinUrls={snapshot.joinUrls} listenOn={listenOn} />}
        {/* On a narrow window the two panels are items of the grid, so that who waits can go above the invitation. */}
        <div className="flex flex-col gap-4 max-lg:contents">
          <Panel className={snapshot.waiting.length > 0 ? 'max-lg:order-first' : ''}>
            <PanelHeader title={t('dm.waiting.title')} action={snapshot.waiting.length > 0 ? <Badge tone="pending">{snapshot.waiting.length}</Badge> : undefined} />
            {snapshot.waiting.length === 0 ? (
              <p className="m-0 p-4 text-muted-foreground">{t('dm.waiting.empty')}</p>
            ) : (
              <>
                <p className="m-0 px-4 pt-3 text-sm text-muted-foreground">{t('dm.waiting.compare')}</p>
                <ul className="m-0 list-none p-0">
                  {snapshot.waiting.map((w) => (
                    <Request key={w.key} request={w} state={state} run={run} refuse={refuse} />
                  ))}
                </ul>
              </>
            )}
          </Panel>
          <Panel>
            <PanelHeader title={t('dm.members.title')} />
            <ul className="m-0 list-none p-0">
              {Object.entries(state.members).map(([id, m]) => (
                <li key={id} className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
                  <span className="flex-1 font-medium">{m.name}</span>
                  <Badge tone={m.role === 'dm' ? 'accent' : 'neutral'}>{t(m.role === 'dm' ? 'dm.members.dm' : 'dm.members.player')}</Badge>
                  {m.role === 'player' && <PlayerCharacters person={id} name={m.name} state={state} run={run} />}
                  {m.role === 'player' && <Devices bridge={bridge} person={id} name={m.name} devices={state.devices} accounts={server !== undefined} run={run} />}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
