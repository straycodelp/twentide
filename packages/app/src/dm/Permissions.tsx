// The permission matrix, for everyone or one player. A request the DM need not approve
// can still be undone from the history; a `no` on a player's own character is still a request, unless the DM turns
// requests off for the category, for everyone or one player.
import { Fragment, useState } from 'react';
import { cellFor, requestsFor, type Category, type CampaignState, type PermissionValue, type RequestsValue, type Scope } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import type { Run } from './desk.ts';

/** The cells a player's screen can reach. */
const CELLS: readonly { readonly category: Category, readonly scope: Scope, readonly label: MessageKey }[] = [
  { category: 'play', scope: 'mine', label: 'dm.perm.playMine' },
  { category: 'play', scope: 'others', label: 'dm.perm.playOthers' },
  { category: 'advance', scope: 'mine', label: 'dm.perm.advance' },
  { category: 'inventory', scope: 'mine', label: 'dm.perm.inventory' },
  { category: 'acquire', scope: 'mine', label: 'dm.perm.acquire' },
  { category: 'override', scope: 'mine', label: 'dm.perm.override' },
  { category: 'text', scope: 'mine', label: 'dm.perm.text' },
];
const VALUES: readonly PermissionValue[] = ['yes', 'approval', 'no'];
const REQUESTS: readonly RequestsValue[] = ['on', 'off'];

interface RequestsProps {
  readonly state: CampaignState
  readonly run: Run
  /** The player whose override is shown; empty for everyone. */
  readonly player: string
  readonly category: Category
}

/** Under a `no` on their own character: whether players may still ask the DM. */
function Requests({ state, run, player, category }: RequestsProps) {
  const { t } = useI18n();
  const general = requestsFor(undefined, state.permissions.table, category);
  const value = player ? (state.permissions.players[player]?.[category]?.requests ?? '') : general;
  return (
    <label className="small">
      {t('dm.perm.requests')}
      <select value={value} onChange={(e) => void run('setPermissions', { ...(player && { player }), category, requests: e.target.value || null })}>
        {player && <option value="">{t('dm.perm.same', { value: t(`dm.perm.requests.${general}`) })}</option>}
        {REQUESTS.map((r) => (
          <option key={r} value={r}>
            {t(`dm.perm.requests.${r}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Permissions({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  const [player, setPlayer] = useState('');
  const players = Object.entries(state.members).filter(([, m]) => m.role === 'player');
  const chosen = players.some(([id]) => id === player) ? player : '';
  const override = chosen ? state.permissions.players[chosen] : undefined;
  return (
    <section>
      <h2>{t('dm.perm.title')}</h2>
      <p className="muted small">{t('dm.perm.hint')}</p>
      <div className="card">
        <label>
          {t('dm.perm.for')}
          <select value={chosen} onChange={(e) => setPlayer(e.target.value)}>
            <option value="">{t('dm.perm.everyone')}</option>
            {players.map(([id, m]) => (
              <option key={id} value={id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {CELLS.map(({ category, scope, label }) => {
          const general = cellFor(undefined, state.permissions.table, category, scope);
          // A player with no setting of their own follows everyone's.
          const value = chosen ? (override?.[category]?.[scope] ?? '') : general;
          const asks = scope === 'mine' && (value || general) === 'no';
          return (
            <Fragment key={label}>
              <label>
                {t(label)}
                <select
                  value={value}
                  onChange={(e) => void run('setPermissions', { ...(chosen && { player: chosen }), category, scope, value: e.target.value || null })}
                >
                  {chosen && <option value="">{t('dm.perm.same', { value: t(`dm.perm.${general}`) })}</option>}
                  {VALUES.map((v) => (
                    <option key={v} value={v}>
                      {t(`dm.perm.${v}`)}
                    </option>
                  ))}
                </select>
              </label>
              {asks && <Requests state={state} run={run} player={chosen} category={category} />}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}
