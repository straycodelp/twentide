// What happened at the table, as the player may see it, and the notice of a save their character must make.
import { History as Clock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { inOrder, type HistoryEntry, type PlayerView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { entryText } from '../shared/history-text.ts';
import { commandLabel } from '../shared/outcome.ts';
import { Badge, Btn, EmptyState, PageHeader, Panel } from '../ui/kit.tsx';
import type { Toast } from '../ui/toasts.tsx';
import type { PlayerSession } from './session.ts';

const keyOf = (e: HistoryEntry): string => `${e.at.epoch}:${e.at.seq}`;

/** The day too, for what did not happen today. */
function timeText(time: number, locale: string): string {
  const at = new Date(time);
  const today = at.toDateString() === new Date().toDateString();
  return today ? at.toLocaleTimeString(locale) : at.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

export function History({ view, session }: { readonly view: PlayerView, readonly session: PlayerSession }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { client } = session;
  const entries = [...client.olderHistory, ...inOrder(view.history)].toReversed();
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title={t('history.title')} />
      {entries.length === 0 ? (
        <EmptyState icon={<Clock className="size-8" aria-hidden />} title={t('dm.history.empty')} text="" />
      ) : (
        <Panel>
          <ul className="history m-0 list-none p-0">
            {entries.map((e) => (
              <li key={keyOf(e)} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{commandLabel(t, e.type)}</span>
                  <span className="block text-sm break-words text-muted-foreground">{entryText(t, content, view, e, locale)}</span>
                  <span className="block text-sm text-muted-foreground tabular-nums">{[view.members[e.author]?.name, timeText(e.time, locale)].filter(Boolean).join(' · ')}</span>
                </span>
                {e.status !== 'accepted' && <Badge tone={e.status === 'rejected' ? 'error' : 'pending'}>{t(`status.${e.status}`)}</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {client.moreHistory && (
        <Btn variant="outline" disabled={!client.connected || client.askingHistory} onClick={() => void client.askHistory()}>
          {t('history.older')}
        </Btn>
      )}
    </section>
  );
}

/**
 * A notice for each new save one of the player's characters must make. What the page opened with says nothing, nor does
 * damage sent from here: the sheet asks for its save at once.
 */
export function useSaves(view: PlayerView, push: (toast: Toast) => void): void {
  const { t } = useI18n();
  const seen = useRef<ReadonlySet<string> | null>(null);
  const { history, characters, me } = view;
  useEffect(() => {
    const before = seen.current;
    seen.current = new Set(Object.keys(history));
    if (!before) return;
    for (const [key, e] of Object.entries(history)) {
      if (before.has(key) || e.author === me.person) continue;
      for (const { character, dc } of e.saves ?? []) {
        const c = characters[character];
        // Concentration that ended since asks for nothing.
        if (!c?.concentration) continue;
        push({ id: `${key}:${character}`, tone: 'pending', stays: true, text: t('command.concentrationSave'), detail: t('fight.concentrationDue', { name: c.name, dc }) });
      }
    }
  }, [history, characters, me.person, push, t]);
}
