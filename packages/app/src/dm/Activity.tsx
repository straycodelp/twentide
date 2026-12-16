import { useEffect, useState } from 'react';
import { keyId, type CampaignState, type HistoryEntry, type LogPoint, type Pending } from '@twentide/core';
import type { DeskBridge } from '@twentide/desktop/bridge';
import type { Content } from '../content.ts';
import { useI18n, type Translate } from '../i18n/index.ts';
import { ConfirmButton } from '../shared/ConfirmButton.tsx';
import { useContent } from '../shared/content-context.ts';
import { commandLabel } from '../shared/outcome.ts';
import type { Run } from './desk.ts';

/** The name of the person whose device signed the command. */
function authorName(state: CampaignState, pending: Pending): string | null {
  const id = keyId(pending.command.id.dev);
  const person = id !== null && Object.hasOwn(state.devices, id) ? state.devices[id]?.person : undefined;
  return person ? (state.members[person]?.name ?? null) : null;
}

const COIN_KEYS = { pp: 'coin.pp', gp: 'coin.gp', ep: 'coin.ep', sp: 'coin.sp', cp: 'coin.cp' } as const;

/** The item a command names: a new entry, or an instance the character carries. */
function itemOf(content: Content, state: CampaignState, args: Readonly<Record<string, unknown>>, locale: 'en' | 'it'): string | undefined {
  if (typeof args['item'] === 'string') return content.nameOf(args['item'], locale);
  if (typeof args['character'] !== 'string' || typeof args['instance'] !== 'string') return undefined;
  const entry = state.characters[args['character']]?.inventory[args['instance']]?.entry;
  return entry === undefined ? undefined : content.nameOf(entry, locale);
}

function coinsOf(t: Translate, coins: unknown): string | undefined {
  if (typeof coins !== 'object' || coins === null) return undefined;
  const parts = Object.entries(coins).flatMap(([coin, n]) => (typeof n === 'number' && Object.hasOwn(COIN_KEYS, coin) ? [`${n} ${t(COIN_KEYS[coin as keyof typeof COIN_KEYS])}`] : []));
  return parts.length > 0 ? parts.join(' ') : undefined;
}


/** The character and what else a command names, as words. */
function about(t: Translate, content: Content, state: CampaignState, args: Readonly<Record<string, unknown>>, locale: 'en' | 'it'): string {
  const character = typeof args['character'] === 'string' ? state.characters[args['character']]?.name : undefined;
  const item = itemOf(content, state, args, locale);
  const quantity = typeof args['quantity'] === 'number' && args['quantity'] > 1 ? `×${args['quantity']}` : undefined;
  const coins = coinsOf(t, args['coins']);
  const cls = typeof args['class'] === 'string' ? content.nameOf(args['class'], locale) : undefined;
  const name = typeof args['name'] === 'string' ? args['name'] : undefined;
  const condition = typeof args['condition'] === 'string' ? content.nameOf(args['condition'], locale) : undefined;
  const level = typeof args['level'] === 'number' ? t('sheet.slotLevel', { level: String(args['level']) }) : undefined;
  const numbers = ['amount', 'die', 'roll'].flatMap((k) => (typeof args[k] === 'number' || typeof args[k] === 'string' ? [String(args[k])] : []));
  return [character ?? name, cls, condition, level, item, quantity, coins, ...numbers].filter(Boolean).join(' · ');
}

export function Requests({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const pending = Object.entries(state.pending);
  if (pending.length === 0) return <p className="muted">{t('dm.requests.empty')}</p>;
  return (
    <section>
      {pending.map(([key, p]) => (
        <div className="card" key={key}>
          <h3>{commandLabel(t, p.command.type)}</h3>
          <p>{about(t, content, state, p.command.args, locale)}</p>
          <p className="muted small">{t('dm.requests.from', { name: authorName(state, p) ?? t('common.unknown') })}</p>
          <div className="row">
            <button onClick={() => void run('approve', { command: key })}>{t('dm.requests.approve')}</button>
            <button className="secondary" onClick={() => void run('deny', { command: key })}>
              {t('dm.requests.deny')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

export function HistoryList({ bridge, state, at, run }: {
  readonly bridge: DeskBridge
  readonly state: CampaignState
  readonly at: LogPoint | null
  readonly run: Run
}) {
  const { t, locale } = useI18n();
  const content = useContent();
  const [entries, setEntries] = useState<readonly HistoryEntry[]>([]);
  useEffect(() => {
    void bridge.history().then(setEntries);
  }, [bridge, at?.epoch, at?.seq]);
  if (entries.length === 0) return <p className="muted">{t('dm.history.empty')}</p>;
  return (
    <ul className="list">
      {entries.toReversed().map((e) => {
        const { command } = e;
        const of = typeof e.summary['of'] === 'string' ? commandLabel(t, e.summary['of']) : null;
        return (
          <li key={`${e.at.epoch}:${e.at.seq}`}>
            <span className="muted small">{new Date(e.time).toLocaleTimeString(locale)}</span>
            <span>{commandLabel(t, e.type)}</span>
            <span className="muted small">{[of, about(t, content, state, e.summary, locale)].filter(Boolean).join(' · ')}</span>
            {e.status !== 'accepted' && <span className={`badge ${e.status}`}>{t(`status.${e.status}`)}</span>}
            {/* Offered on what changed a character; the campaign's own commands have their screens. */}
            {command !== undefined && typeof e.summary['character'] === 'string' && (
              <ConfirmButton className="undo" label={t('history.undo')} confirm={t('history.confirmUndo')} onConfirm={() => void run('undo', { command })} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
