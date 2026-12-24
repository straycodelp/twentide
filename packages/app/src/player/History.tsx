// What happened at the table, as the player may see it, and the notice of a save their character must make.
import { History as Clock } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { inOrder, type HistoryEntry, type PlayerView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { dueSaves, type AskDue } from '../shared/due-saves.ts';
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
                  <span className="block text-sm wrap-break-word text-muted-foreground">{entryText(t, content, view, e, locale)}</span>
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

/** The DC of the next save a character of the player owes. */
export function useDueSaves({ history }: PlayerView): AskDue {
  return useCallback((character) => Promise.resolve(dueSaves(inOrder(history), character)[0]?.dc ?? null), [history]);
}

/**
 * A notice for each new save one of the player's characters must make, gone once it is made or void. What the page
 * opened with says nothing, nor does damage sent from here: the sheet asks for its save at once.
 */
export function useSaves(view: PlayerView, push: (toast: Toast) => void, dismiss: (id: string) => void, makeSave: (character: string) => void): void {
  const { t } = useI18n();
  const seen = useRef<ReadonlySet<string> | null>(null);
  const said = useRef<ReadonlySet<string>>(new Set());
  const { history, characters, me } = view;
  // The toast outlives the render that made it: it asks for the latest way to open the save.
  const open = useRef(makeSave);
  open.current = makeSave;
  useEffect(() => {
    const before = seen.current;
    seen.current = new Set(Object.keys(history));
    if (!before) return;
    const entries = inOrder(history);
    const due = me.characters.flatMap((character) => {
      const c = characters[character];
      return c?.concentration ? dueSaves(entries, character).map((s) => ({ id: `${s.entry}:${character}`, character, entry: s.entry, name: c.name, dc: s.dc })) : [];
    });
    const owed = new Set(due.map((d) => d.id));
    const fresh = due.filter((d) => !before.has(d.entry) && history[d.entry]?.author !== me.person);
    for (const id of said.current) if (!owed.has(id)) dismiss(id);
    for (const { id, character, name, dc } of fresh) {
      push({ id, tone: 'pending', stays: true, text: t('command.concentrationSave'), detail: t('fight.concentrationDue', { name, dc }), action: { label: t('conc.save'), run: () => open.current(character) } });
    }
    said.current = new Set([...[...said.current].filter((id) => owed.has(id)), ...fresh.map((d) => d.id)]);
  }, [history, characters, me, push, dismiss, t]);
}
