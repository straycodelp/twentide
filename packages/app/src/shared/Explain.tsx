// A number of the sheet that opens on what it is made of; for the DM it also takes a fixed value.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Character, DerivedSheet, ExplainTarget } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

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

  const parts = open && target ? explain(character, target)?.parts : undefined;
  const refText = (ref: string | null): string => (ref === null ? '' : ABILITIES.includes(ref) ? t(`ability.${ref}` as MessageKey) : nameOf(ref, locale));
  const number = Number(typed);
  const valid = typed.trim() !== '' && Number.isInteger(number);
  const force = (value: number | null): void => {
    if (!send || overrideKey === undefined) return;
    send('setOverride', { character: character.id, key: overrideKey, value });
    setTyped('');
    setOpen(false);
  };

  return (
    <span className={block ? 'explain block' : 'explain'} ref={root}>
      <button type="button" className={`${className} explain-button${forced ? ' forced' : ''}${block ? ' w-full' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        {children}
        {forced && <span className="forced-mark" role="img" aria-label={t('explain.forced')} />}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={title}>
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
          {send && overrideKey !== undefined && (
            <div className="row">
              <input type="number" inputMode="numeric" className="amount" aria-label={t('explain.value')} value={typed} placeholder={forced ? String(forced.value) : ''} onChange={(e) => setTyped(e.target.value)} />
              <button disabled={!valid} onClick={() => force(number)}>
                {t('explain.force')}
              </button>
              {forced && (
                <button className="secondary" onClick={() => force(null)}>
                  {t('explain.remove')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
