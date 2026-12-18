// A number of the sheet that opens on what it is made of; for the DM it also takes a fixed value.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Character, DerivedSheet, ExplainTarget } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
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
    <span className={block ? 'explain block' : 'explain'} ref={root}>
      <button type="button" className={`${className} explain-button${forced ? ' forced' : ''}${block ? ' w-full' : ''}`} aria-expanded={open} onClick={() => { setOpen(!open); setAsked(false); }}>
        {children}
        {forced && <span className="forced-mark" role="img" aria-label={t('explain.forced')} />}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={title} ref={panel}>
          <h4>{title}</h4>
          {parts && (
            <ul className="parts">
              {parts.map((p, i) => (
                <li key={`${p.part}-${i}`}>
                  <span>
                    {t(`explain.${p.part}` as MessageKey)}
                    {p.ref !== null && ` · ${refText(p.ref)}`}
                  </span>
                  <strong>{signed(p.value)}</strong>
                </li>
              ))}
            </ul>
          )}
          {forced && <p className="muted small">{t('explain.forcedBy', { value: forced.value, computed: forced.computed })}</p>}
          {forced && why && <p className="muted small">{t('explain.why', { note: why })}</p>}
          {send && overrideKey !== undefined && (
            <>
              <div className="row">
                <input type="number" inputMode="numeric" className="amount" aria-label={t('explain.value')} value={typed} placeholder={forced ? String(forced.value) : ''} onChange={(e) => setTyped(e.target.value)} />
                <input type="text" maxLength={500} aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <div className="row">
                <button disabled={!valid} onClick={() => force(number)}>
                  {t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name: title })}
                </button>
                {forced && (
                  <button className="secondary" onClick={() => force(null)}>
                    {t(mode === 'ask' ? 'explain.askRemove' : 'explain.remove', { name: title })}
                  </button>
                )}
              </div>
              {asked && <p className="muted small" role="status">{t('explain.asked')}</p>}
            </>
          )}
        </div>
      )}
    </span>
  );
}
