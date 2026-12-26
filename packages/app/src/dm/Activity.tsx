import { Check, Inbox, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { keyId, type CampaignState, type HistoryEntry, type LogPoint, type Pending } from '@twentide/core';
import type { DeskBridge } from '@twentide/server/bridge';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useContent } from '../shared/content-context.ts';
import { entryText } from '../shared/history-text.ts';
import { requestText } from '../shared/request-text.ts';
import { commandLabel, ruleText } from '../shared/outcome.ts';
import { Badge, Btn, EmptyState, PageHeader, Panel } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

/** The name of the person whose device signed the command. */
export function authorName(state: CampaignState, pending: Pending): string | null {
  const id = keyId(pending.command.id.dev);
  const person = id !== null && Object.hasOwn(state.devices, id) ? state.devices[id]?.person : undefined;
  return person ? (state.members[person]?.name ?? null) : null;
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
          {pending.map(([key, p]) => {
            const character = typeof p.command.args['character'] === 'string' ? state.characters[p.command.args['character']] : undefined;
            const asked = requestText(t, content, state, p.command, locale, { open: true, character });
            return (
            <li key={key}>
              <Panel className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="m-0 font-serif text-xl font-semibold wrap-break-word">{asked.title ?? commandLabel(t, p.command.type)}</h3>
                  <p className="m-0 mt-1">{asked.detail}</p>
                  {p.exceptions?.map((rule) => (
                    <p key={rule} className="m-0 mt-1 text-sm">
                      {ruleText(t, rule)}
                    </p>
                  ))}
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
            );
          })}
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
              const text = entryText(t, content, state, e, locale);
              return (
                <li key={`${e.at.epoch}:${e.at.seq}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 last:border-b-0">
                  <span className="w-24 shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums">{new Date(e.time).toLocaleTimeString(locale)}</span>
                  <span className="min-w-40 flex-1">
                    <span className="font-medium">{commandLabel(t, e.type)}</span>
                    <span className="text-sm text-muted-foreground"> {text}</span>
                  </span>
                  {e.waived?.map((rule) => (
                    <Badge key={rule} tone="pending">
                      {ruleText(t, rule)}
                    </Badge>
                  ))}
                  {e.status !== 'accepted' && <Badge tone={e.status === 'rejected' ? 'error' : 'pending'}>{t(`status.${e.status}`)}</Badge>}
                  {/* Offered on what changed a character; the campaign's own commands have their screens. */}
                  {command !== undefined && (typeof e.summary['character'] === 'string' || (e.targets?.length ?? 0) > 0) && (
                    <ConfirmButton label={t('history.undo')} question={t('history.confirmUndo', { what: [commandLabel(t, e.type), text].filter(Boolean).join(' · ') })} onConfirm={() => void run('undo', { command })}>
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
