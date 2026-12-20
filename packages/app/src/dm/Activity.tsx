import { Check, Inbox, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { keyId, type CampaignState, type HistoryEntry, type HistoryTarget, type LogPoint, type Pending } from '@twentide/core';
import type { DeskBridge } from '@twentide/desktop/bridge';
import type { Content } from '../content.ts';
import { useI18n, type Translate } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useContent } from '../shared/content-context.ts';
import { commandLabel } from '../shared/outcome.ts';
import { Badge, Btn, EmptyState, PageHeader, Panel } from '../ui/kit.tsx';
import { correctionText } from './correction-text.ts';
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
  // An import carries the whole character, under no id of this campaign.
  const carried = args['character'] as { readonly name?: unknown } | string | null | undefined;
  const character = typeof carried === 'string' ? state.characters[carried]?.name : typeof carried?.name === 'string' ? carried.name : undefined;
  const item = itemOf(content, state, args, locale);
  const quantity = typeof args['quantity'] === 'number' && args['quantity'] > 1 ? `×${args['quantity']}` : undefined;
  const coins = coinsOf(t, args['coins']);
  const cls = typeof args['class'] === 'string' ? content.nameOf(args['class'], locale) : undefined;
  // A correction names its subclass among the changes; a choice names it here.
  const subclass = typeof args['subclass'] === 'string' && args['field'] === undefined ? content.nameOf(args['subclass'], locale) : undefined;
  const name = typeof args['name'] === 'string' ? args['name'] : undefined;
  const condition = typeof args['condition'] === 'string' ? content.nameOf(args['condition'], locale) : undefined;
  const entry = typeof args['entry'] === 'string' ? content.nameOf(args['entry'], locale) : undefined;
  const level = typeof args['level'] === 'number' ? t('sheet.slotLevel', { level: String(args['level']) }) : undefined;
  const numbers = ['amount', 'die', 'roll'].flatMap((k) => (typeof args[k] === 'number' || typeof args[k] === 'string' ? [String(args[k])] : []));
  return [character ?? name, cls, subclass, entry, condition, level, item, quantity, coins, ...numbers, ...correctionText(t, content.nameOf, args, locale)].filter(Boolean).join(' · ');
}

/** The targets of a command on several creatures, each with its amount; one gone from the fight is a question mark. */
export function targetsText(state: CampaignState, targets: readonly HistoryTarget[] | undefined): string | undefined {
  if (targets === undefined) return undefined;
  return targets
    .map(({ target, amount }) => {
      const name = 'character' in target ? state.characters[target.character]?.name : monsterName(state, target.combatant);
      return `${name ?? '?'} ${amount}`;
    })
    .join(', ');
}

function monsterName(state: CampaignState, combatant: string): string | undefined {
  const c = state.combat !== null && Object.hasOwn(state.combat.combatants, combatant) ? state.combat.combatants[combatant] : undefined;
  return c?.kind === 'monster' ? c.name : undefined;
}

export function Requests({ state, run }: { readonly state: CampaignState, readonly run: Run }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const pending = Object.entries(state.pending);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('dm.tab.requests')} sub={t('dm.requests.hint')} />
      {pending.length === 0 ? (
        <EmptyState icon={<Inbox className="size-8" aria-hidden />} title={t('dm.requests.empty')} text={t('dm.requests.emptyHint')} />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {pending.map(([key, p]) => (
            <li key={key}>
              <Panel className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="m-0 font-serif text-xl font-semibold">{commandLabel(t, p.command.type)}</h3>
                  <p className="m-0 mt-1">{about(t, content, state, p.command.args, locale)}</p>
                  <p className="m-0 mt-1 text-sm text-muted-foreground">{t('dm.requests.from', { name: authorName(state, p) ?? t('common.unknown') })}</p>
                </div>
                <Btn variant="success" onClick={() => void run('approve', { command: key })}>
                  <Check className="size-4" aria-hidden /> {t('dm.requests.approve')}
                </Btn>
                <Btn variant="outline" onClick={() => void run('deny', { command: key })}>
                  <X className="size-4" aria-hidden /> {t('dm.requests.deny')}
                </Btn>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('dm.tab.history')} />
      {entries.length === 0 ? (
        <p className="m-0 text-muted-foreground">{t('dm.history.empty')}</p>
      ) : (
        <Panel>
          <ul className="m-0 list-none p-0">
            {entries.toReversed().map((e) => {
              const { command } = e;
              const of = typeof e.summary['of'] === 'string' ? commandLabel(t, e.summary['of']) : null;
              return (
                <li key={`${e.at.epoch}:${e.at.seq}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 last:border-b-0">
                  <span className="w-24 shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums">{new Date(e.time).toLocaleTimeString(locale)}</span>
                  <span className="min-w-40 flex-1">
                    <span className="font-medium">{commandLabel(t, e.type)}</span>
                    <span className="text-sm text-muted-foreground"> {[of, about(t, content, state, e.summary, locale), targetsText(state, e.targets)].filter(Boolean).join(' · ')}</span>
                  </span>
                  {e.status !== 'accepted' && <Badge tone={e.status === 'rejected' ? 'error' : 'pending'}>{t(`status.${e.status}`)}</Badge>}
                  {/* Offered on what changed a character; the campaign's own commands have their screens. */}
                  {command !== undefined && (typeof e.summary['character'] === 'string' || (e.targets?.length ?? 0) > 0) && (
                    <ConfirmButton label={t('history.undo')} question={t('history.confirmUndo', { what: [commandLabel(t, e.type), about(t, content, state, e.summary, locale), targetsText(state, e.targets)].filter(Boolean).join(' · ') })} onConfirm={() => void run('undo', { command })}>
                      <Undo2 className="size-4" aria-hidden /> {t('history.undo')}
                    </ConfirmButton>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}
