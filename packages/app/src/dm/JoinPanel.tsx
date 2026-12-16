import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { DeskSnapshot } from '@twentide/desktop/bridge';
import type { CampaignState } from '@twentide/core';
import { personId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import type { Run } from './desk.ts';

/** The QR of the address the table listens on; choosing another moves the table there. */
export function JoinPanel({ joinUrls, listenOn }: { readonly joinUrls: readonly string[], readonly listenOn: (address: string) => void }) {
  const { t } = useI18n();
  const [image, setImage] = useState('');
  const url = joinUrls[0];
  useEffect(() => {
    if (url) void QRCode.toDataURL(url, { margin: 1, width: 320 }).then(setImage);
  }, [url]);
  if (!url) return <p className="banner">{t('dm.join.noNetwork')}</p>;
  return (
    <section className="card">
      <h2>{t('dm.join.title')}</h2>
      <p>{t('dm.join.hint')}</p>
      {image && <img className="qr" src={image} alt={url} data-url={url} />}
      {joinUrls.length > 1 && (
        <label>
          {t('dm.join.address')}
          <select value={new URL(url).hostname} onChange={(e) => listenOn(e.target.value)}>
            {joinUrls.map((u) => (
              <option key={u} value={new URL(u).hostname}>
                {new URL(u).host}
              </option>
            ))}
          </select>
        </label>
      )}
      <details className="help">
        <summary>{t('dm.join.help.title')}</summary>
        <ul>
          <li>{t('dm.join.help.network')}</li>
          <li>{t('dm.join.help.vpn')}</li>
          <li>{t('dm.join.help.firewall')}</li>
        </ul>
      </details>
    </section>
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
  const [person, setPerson] = useState(NEW);
  const [name, setName] = useState(request.name);
  const [busy, setBusy] = useState(false);
  const admit = async (): Promise<void> => {
    setBusy(true);
    let id = person;
    if (person === NEW) {
      id = personId();
      if (!(await run('addMember', { person: id, name: name.trim() }))) return setBusy(false);
    }
    if (!(await run('admitDevice', { device: request.key, person: id }))) setBusy(false);
  };
  return (
    <div className="card">
      <h3>{request.name || t('common.unknown')}</h3>
      <p className="code">{request.code}</p>
      <label>
        {t('dm.members.player')}
        <select value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value={NEW}>{t('dm.waiting.newPlayer')}</option>
          {players.map(([id, m]) => (
            <option key={id} value={id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {person === NEW && (
        <label>
          {t('dm.waiting.playerName')}
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <div className="row">
        <button disabled={busy || (person === NEW && !name.trim())} onClick={() => void admit()}>
          {t('dm.waiting.admit')}
        </button>
        <button className="secondary" onClick={() => refuse(request.key)}>
          {t('dm.waiting.refuse')}
        </button>
      </div>
    </div>
  );
}

export function Players({ snapshot, state, run, refuse, listenOn, trustNetwork }: {
  readonly snapshot: DeskSnapshot
  readonly state: CampaignState
  readonly run: Run
  readonly refuse: (key: string) => void
  readonly listenOn: (address: string) => void
  readonly trustNetwork: () => void
}) {
  const { t } = useI18n();
  const devices = Object.values(state.devices).filter((d) => !d.revoked);
  return (
    <>
      {snapshot.publicNetwork && (
        <div className="banner warning">
          <p>{t('dm.publicNetwork')}</p>
          <button className="secondary" onClick={trustNetwork}>{t('dm.trustNetwork')}</button>
        </div>
      )}
      {snapshot.alerts.suspicious && <p className="banner warning">{t('dm.suspicious')}</p>}
      {snapshot.alerts.reusedCounters.map((r) => (
        <p className="banner warning" key={r.key}>{t('dm.counterReused', { name: r.name })}</p>
      ))}
      <section>
        <h2>{t('dm.waiting.title')}</h2>
        {snapshot.waiting.length === 0 ? <p className="muted">{t('dm.waiting.empty')}</p> : <p className="muted small">{t('dm.waiting.compare')}</p>}
        {snapshot.waiting.map((w) => (
          <Request key={w.key} request={w} state={state} run={run} refuse={refuse} />
        ))}
      </section>
      <JoinPanel joinUrls={snapshot.joinUrls} listenOn={listenOn} />
      <section>
        <h2>{t('dm.members.title')}</h2>
        <ul className="list">
          {Object.entries(state.members).map(([id, m]) => (
            <li key={id}>
              <span>{m.name}</span>
              <span className="badge">{t(m.role === 'dm' ? 'dm.members.dm' : 'dm.members.player')}</span>
              {m.role === 'player' && <span className="muted small">{t('dm.members.devices', { count: devices.filter((d) => d.person === id).length })}</span>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
