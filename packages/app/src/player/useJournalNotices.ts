// A notice for each entry of the journal the DM reveals, and how many wait to be read.
import { useEffect, useState } from 'react';
import type { PlayerView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import type { Toast } from '../ui/toasts.tsx';

const KEY = 'twentide-journal-read';

/** The entries already read in this tab; null before the first look, when nothing counts as new. */
function readBefore(campaign: string): ReadonlySet<string> | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(`${KEY}:${campaign}`) ?? 'null');
    return Array.isArray(saved) ? new Set(saved.map(String)) : null;
  } catch {
    return null;
  }
}

export function useJournalNotices({ campaign, journal }: PlayerView, reading: boolean, push: (toast: Toast) => void, open: () => void): number {
  const { t } = useI18n();
  const ids = Object.keys(journal);
  const [read, setRead] = useState<ReadonlySet<string>>(() => readBefore(campaign.name) ?? new Set(ids));
  const [said, setSaid] = useState<ReadonlySet<string>>(() => new Set(ids));
  const unread = ids.filter((id) => !read.has(id));
  useEffect(() => {
    if (reading && unread.length > 0) setRead(new Set(ids));
    sessionStorage.setItem(`${KEY}:${campaign.name}`, JSON.stringify([...read]));
    const fresh = ids.filter((id) => !said.has(id));
    if (fresh.length === 0) return;
    setSaid(new Set(ids));
    if (reading) return;
    for (const id of fresh) push({ id: `journal:${id}`, text: t('journal.revealed'), detail: journal[id]?.title, action: { label: t('journal.read'), run: open } });
  });
  return unread.length;
}
