// Experience points for several characters at once: one amount for all, and a different one for whoever needs it.
import { useState } from 'react';
import { Award } from 'lucide-react';
import { MAX_EXPERIENCE, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const FIELD = 'h-11 w-28 rounded-md border border-border bg-background px-3 text-foreground';

/** A typed amount: a whole number from 1 up, else null. */
const amountOf = (text: string): number | null => {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= MAX_EXPERIENCE ? n : null;
};

function Choose({ characters, run, onClose }: { readonly characters: readonly Character[], readonly run: Run, readonly onClose: () => void }) {
  const { t } = useI18n();
  const [all, setAll] = useState('');
  // What was typed for one character; empty falls back to the amount for all.
  const [single, setSingle] = useState<Readonly<Record<string, string>>>({});
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const targets = characters.flatMap((c) => {
    const amount = amountOf(single[c.id] ?? '') ?? amountOf(all);
    return off.has(c.id) || amount === null ? [] : [{ target: { character: c.id }, amount }];
  });
  const go = async (): Promise<void> => {
    setBusy(true);
    const sent = await run('gainExperience', { targets });
    setBusy(false);
    if (sent) onClose();
  };
  return (
    <div className="flex flex-col gap-4">
      <label className="m-0 flex flex-col gap-1 text-sm text-muted-foreground">
        {t('xp.everyone')}
        <input type="number" inputMode="numeric" min={1} max={MAX_EXPERIENCE} className={FIELD} value={all} onChange={(e) => setAll(e.target.value)} />
      </label>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {characters.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3">
            <label className="m-0 flex min-h-11 min-w-40 flex-1 flex-row items-center gap-2 text-base text-foreground">
              <input
                type="checkbox"
                className="size-5 min-h-0 accent-primary"
                checked={!off.has(c.id)}
                onChange={(e) => setOff(new Set(e.target.checked ? [...off].filter((x) => x !== c.id) : [...off, c.id]))}
              />
              {c.name}
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_EXPERIENCE}
              className={FIELD}
              aria-label={t('xp.of', { name: c.name })}
              placeholder={all}
              value={single[c.id] ?? ''}
              onChange={(e) => setSingle({ ...single, [c.id]: e.target.value })}
            />
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <Btn variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Btn>
        <Btn variant="primary" disabled={busy || targets.length === 0} onClick={() => void go()}>
          {t('xp.go', { count: targets.length })}
        </Btn>
      </div>
    </div>
  );
}

export function GiveExperience({ characters, run }: { readonly characters: readonly Character[], readonly run: Run }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const active = characters.filter((c) => !c.archived);
  return (
    <>
      <Btn variant="outline" disabled={active.length === 0} onClick={() => setOpen(true)}>
        <Award className="size-4" aria-hidden /> {t('xp.give')}
      </Btn>
      <Overlay open={open} onClose={() => setOpen(false)} title={t('xp.give')}>
        <Choose characters={active} run={run} onClose={() => setOpen(false)} />
      </Overlay>
    </>
  );
}
