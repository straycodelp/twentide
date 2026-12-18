// A number of the sheet that opens on what it is made of; for the DM it also takes a fixed value.
import { PenLine } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Character, DerivedSheet, ExplainTarget } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';
import { useRepairMode } from './repair-context.ts';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet
  /** The number's title in the panel. */
  readonly title: string
  readonly target?: ExplainTarget | undefined
  /** The key a fixed value is stored under; without it the number cannot be forced. */
  readonly overrideKey?: string | undefined
  /** Given, the panel takes a fixed value. */
  readonly send?: Send | undefined
  readonly className?: string
  /** Fills the cell it is in, instead of sitting in the line. */
  readonly block?: boolean
  readonly children: ReactNode
}

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function Explain({ character, sheet, title, target, overrideKey, send, className = 'stat', block = false, children }: Props) {
  const { t, locale } = useI18n();
  const { explain, nameOf } = useContent();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const forced = overrideKey === undefined ? undefined : (Object.hasOwn(sheet.overridden, overrideKey) ? sheet.overridden[overrideKey] : undefined);
  const [typed, setTyped] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState('');
  const [asked, setAsked] = useState(false);
  const mode = useRepairMode();
  const why = overrideKey === undefined ? undefined : character.overrides[overrideKey]?.note;

  useEffect(() => {
    if (!open) return undefined;
    const close = (e: Event): void => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [open]);

  // The panel opens under its number; where that would leave the screen, it slides back in.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    el.style.left = '';
    const over = el.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) el.style.left = `${-over}px`;
  }, [open, asked]);

  const parts = open && target ? explain(character, target)?.parts : undefined;
  const refText = (ref: string | null): string => (ref === null ? '' : ABILITIES.includes(ref) ? t(`ability.${ref}` as MessageKey) : nameOf(ref, locale));
  const number = Number(typed);
  const valid = typed.trim() !== '' && Number.isInteger(number);
  const force = (value: number | null): void => {
    if (!send || overrideKey === undefined) return;
    const text = note.trim();
    send('setOverride', { character: character.id, key: overrideKey, value, ...(text !== '' && value !== null && { note: text }) });
    setTyped('');
    setNote('');
    if (mode === 'ask') setAsked(true);
    else setOpen(false);
  };

  return (
    <span className={cn('relative', block ? 'block' : 'inline-block')} ref={root}>
      <button type="button" className={cn('explain-button', className, forced && 'forced', block && 'w-full')} aria-expanded={open} onClick={() => { setOpen(!open); setAsked(false); }}>
        {children}
        {forced && (
          <span className="forced-mark absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-pending text-background" role="img" aria-label={t('explain.forced')}>
            <PenLine className="size-3" aria-hidden />
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          ref={panel}
          className="absolute top-full left-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-1rem)] animate-in flex-col gap-3 rounded-lg border border-border bg-popover p-4 text-left text-base font-normal whitespace-normal text-foreground shadow-2xl shadow-black/40 fade-in zoom-in-95"
        >
          <h4 className="m-0 font-serif text-lg leading-snug font-semibold">{title}</h4>
          {forced && (
            <p className="m-0 rounded-md bg-pending/15 px-3 py-2 text-sm">
              {t('explain.forcedBy', { value: forced.value, computed: forced.computed })}
              {why && <span className="mt-1 block text-muted-foreground">{t('explain.why', { note: why })}</span>}
            </p>
          )}
          {parts && (
            <ul className="m-0 flex list-none flex-col p-0 text-sm">
              {parts.map((p, i) => (
                <li key={`${p.part}-${i}`} className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-b-0">
                  <span className="text-muted-foreground">
                    {t(`explain.${p.part}` as MessageKey)}
                    {p.ref !== null && ` · ${refText(p.ref)}`}
                  </span>
                  <strong className="font-medium tabular-nums">{signed(p.value)}</strong>
                </li>
              ))}
            </ul>
          )}
          {send && overrideKey !== undefined && (
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <input type="number" inputMode="numeric" className="w-full tabular-nums" aria-label={t('explain.value')} value={typed} placeholder={forced ? String(forced.value) : t('explain.value')} onChange={(e) => setTyped(e.target.value)} />
              <input type="text" maxLength={500} className="w-full" aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Btn size="sm" variant="primary" disabled={!valid} onClick={() => force(number)}>
                  {t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name: title })}
                </Btn>
                {forced && (
                  <Btn size="sm" variant="outline" onClick={() => force(null)}>
                    {t(mode === 'ask' ? 'explain.askRemove' : 'explain.remove', { name: title })}
                  </Btn>
                )}
              </div>
              {asked && <p className="m-0 text-sm text-muted-foreground" role="status">{t('explain.asked')}</p>}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
