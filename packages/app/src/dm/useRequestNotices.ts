// A notice for each request that arrives, with a way to answer it from where the DM is.
import { useEffect, useRef } from 'react';
import type { CampaignState } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n } from '../i18n/index.ts';
import { commandLabel } from '../shared/outcome.ts';
import { requestText } from '../shared/request-text.ts';
import type { Toast } from '../ui/toasts.tsx';
import { authorName } from './Activity.tsx';
import type { Run } from './desk.ts';

const idOf = (key: string): string => `request:${key}`;

/** What waited when the campaign was opened says nothing, and the page of the requests needs no notice. */
export function useRequestNotices({ state, content, onRequests, run, push, dismiss }: {
  readonly state: CampaignState | null
  readonly content: Content | null
  readonly onRequests: boolean
  readonly run: Run
  readonly push: (toast: Toast) => void
  readonly dismiss: (id: string) => void
}): void {
  const { t, locale } = useI18n();
  const seen = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!state || !content) return;
    const before = seen.current;
    seen.current = new Set(Object.keys(state.pending));
    if (!before) return;
    for (const key of before) if (!seen.current.has(key)) dismiss(idOf(key));
    if (onRequests) {
      for (const key of seen.current) dismiss(idOf(key));
      return;
    }
    for (const [key, pending] of Object.entries(state.pending)) {
      if (before.has(key)) continue;
      const { args, type } = pending.command;
      const character = typeof args['character'] === 'string' ? state.characters[args['character']] : undefined;
      const { title, detail } = requestText(t, content, state, pending.command, locale, { open: true, character, by: authorName(state, pending) ?? t('common.unknown') });
      const from = t('dm.requests.from', { name: authorName(state, pending) ?? t('common.unknown') });
      const approve = (): void => {
        dismiss(idOf(key));
        void run('approve', { command: key });
      };
      const deny = (): void => {
        dismiss(idOf(key));
        void run('deny', { command: key });
      };
      push({ id: idOf(key), tone: 'pending', stays: true, text: title ?? commandLabel(t, type), detail: [detail, from].filter(Boolean).join(' · '), action: { label: t('dm.requests.approve'), run: approve }, refuse: { label: t('dm.requests.deny'), run: deny } });
    }
  }, [state, content, onRequests, run, push, dismiss, t, locale]);
}
