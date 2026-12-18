// The permission matrix, for everyone or one player. A request the DM need not approve
// can still be undone from the history; a `no` on a player's own character is still a request, unless the DM turns
// requests off for the category, for everyone or one player.
import { useState } from 'react';
import { cellFor, requestsFor, type Category, type CampaignState, type PermissionValue, type RequestsValue, type Scope } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { Btn, Panel, Segmented, type Tone } from '../ui/kit.tsx';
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
const TONE: Readonly<Record<PermissionValue, Tone>> = { yes: 'success', approval: 'pending', no: 'error' };
/** A player with no setting of their own follows everyone's. */
const SAME = '';

interface RowProps {
  readonly state: CampaignState
  readonly run: Run
  /** The player whose override is shown; empty for everyone. */
  readonly player: string
  readonly category: Category
}

/** Under a `no` on their own character: whether players may still ask the DM. */
function Requests({ state, run, player, category }: RowProps) {
  const { t } = useI18n();
  const general = requestsFor(undefined, state.permissions.table, category);
  const value: RequestsValue | typeof SAME = player ? (state.permissions.players[player]?.[category]?.requests ?? SAME) : general;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pl-4">
      <span className="text-sm text-muted-foreground">
        {t('dm.perm.requests')}
        {value === SAME && ` · ${t(`dm.perm.requests.${general}`)}`}
      </span>
      <Segmented<RequestsValue | typeof SAME>
        label={t('dm.perm.requests')}
        value={value}
        options={[...(player ? [{ id: SAME, label: t('dm.perm.sameShort') } as const] : []), ...REQUESTS.map((id) => ({ id, label: t(`dm.perm.requests.${id}`) }))]}
        onChange={(requests) => void run('setPermissions', { ...(player && { player }), category, requests: requests || null })}
      />
    </div>
  );
}

function Cell({ state, run, player, category, scope, label }: RowProps & { readonly scope: Scope, readonly label: MessageKey }) {
  const { t } = useI18n();
  const general = cellFor(undefined, state.permissions.table, category, scope);
  const own = player ? (state.permissions.players[player]?.[category]?.[scope] ?? SAME) : general;
  const asks = scope === 'mine' && (own || general) === 'no';
  return (
    <li className="flex flex-col gap-2 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-56 flex-1 font-medium">
          {t(label)}
          {own === SAME && <span className="block text-sm font-normal text-muted-foreground">{t('dm.perm.same', { value: t(`dm.perm.${general}`) })}</span>}
        </span>
        <Segmented<PermissionValue | typeof SAME>
          label={t(label)}
          value={own}
          options={[...(player ? [{ id: SAME, label: t('dm.perm.sameShort') } as const] : []), ...VALUES.map((id) => ({ id, label: t(`dm.perm.${id}`), tone: TONE[id] }))]}
          onChange={(value) => void run('setPermissions', { ...(player && { player }), category, scope, value: value || null })}
        />
      </div>
      {asks && <Requests state={state} run={run} player={player} category={category} />}
    </li>
  );
}

export function Permissions({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  const [player, setPlayer] = useState(SAME);
  const players = Object.entries(state.members).filter(([, m]) => m.role === 'player');
  const chosen = players.some(([id]) => id === player) ? player : SAME;
  return (
    <section className="flex flex-col gap-4">
      <p className="m-0 text-muted-foreground">{t('dm.perm.hint')}</p>
      {players.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('dm.perm.for')}>
          {[[SAME, t('dm.perm.everyone')] as const, ...players.map(([id, m]) => [id, m.name] as const)].map(([id, name]) => (
            <Btn key={id} size="sm" variant={chosen === id ? 'primary' : 'outline'} aria-pressed={chosen === id} onClick={() => setPlayer(id)}>
              {name}
              {id !== SAME && state.permissions.players[id] && <span className="size-1.5 rounded-full bg-pending" aria-hidden />}
            </Btn>
          ))}
        </div>
      )}
      <Panel>
        <ul className="m-0 list-none p-0">
          {CELLS.map((cell) => (
            <Cell key={cell.label} state={state} run={run} player={chosen} {...cell} />
          ))}
        </ul>
      </Panel>
    </section>
  );
}
