// The permission matrix, for everyone or one player. A request the DM need not approve
// can still be undone from the history.
import { useState } from 'react';
import { cellFor, type Category, type CampaignState, type PermissionValue, type Scope } from '@twentide/core';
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
          return (
            <label key={label}>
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
          );
        })}
      </div>
    </section>
  );
}
