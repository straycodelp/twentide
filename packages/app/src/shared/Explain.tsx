// A number of the sheet that opens on what it is made of; for the DM it also takes a fixed value.
import { Clock, PenLine } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Character, DerivedSheet, ExplainTarget, ProficiencyLevel } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { useAnchored } from '../ui/useAnchored.ts';
import { useAsked } from './asked-context.ts';
import { useContent } from './content-context.ts';
import { LevelForce } from './LevelForce.tsx';
import type { Send } from './Play.tsx';
import { levelValueName } from './proficiency-level.ts';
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
  /** A skill's proficiency level and the key it is forced under: given, the panel also takes a level. */
  readonly level?: { readonly key: string, readonly current: ProficiencyLevel } | undefined
  /** Given, the panel takes a fixed value. */
  readonly send?: Send | undefined
  readonly className?: string
  /** Fills the cell it is in, instead of sitting in the line. */
  readonly block?: boolean
  readonly children: ReactNode
}

/** The numbers the sheet writes with their sign. */
const BONUSES: ReadonlySet<string> = new Set(['initiative', 'save', 'skill', 'attack', 'spellAttack']);

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function Explain({ character, sheet, title, target, overrideKey, level, send, className = 'stat', block = false, children }: Props) {
  const { t, locale } = useI18n();
  const { explain, nameOf } = useContent();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const forcedOf = (key: string | undefined) => (key === undefined || !Object.hasOwn(sheet.overridden, key) ? undefined : sheet.overridden[key]);
  const forced = forcedOf(overrideKey);
  const forcedLevel = forcedOf(level?.key);
  const [typed, setTyped] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState('');
  const [asked, setAsked] = useState(false);
  const mode = useRepairMode();
  const asking = useAsked('setOverride', { key: overrideKey });
  const askingLevel = useAsked('setOverride', { key: level?.key });
  const waiting = asking ?? askingLevel;
  const noteOf = (key: string | undefined) => (key === undefined ? undefined : character.overrides[key]?.note);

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

  useAnchored(root, panel, open);

  const explained = open && target ? explain(character, target) : null;
  const parts = explained?.parts;
  const total = forced ? forced.computed : explained?.total;
  const refText = (ref: string | null): string => (ref === null ? '' : ABILITIES.includes(ref) ? t(`abilityName.${ref}` as MessageKey) : nameOf(ref, locale));
  const number = Number(typed);
  const valid = typed.trim() !== '' && Number.isInteger(number);
  const force = (key: string | undefined, value: number | null): void => {
    if (!send || key === undefined) return;
    const text = note.trim();
    send('setOverride', { character: character.id, key, value, ...(text !== '' && value !== null && { note: text }) });
    setTyped('');
    setNote('');
    if (mode === 'ask') setAsked(true);
    else setOpen(false);
  };

  return (
    <span className={cn('relative', block ? 'block' : 'inline-block')} ref={root}>
      <button type="button" className={cn('explain-button', className, (forced || forcedLevel) && 'forced', block && 'w-full')} aria-expanded={open} onClick={() => { setOpen(!open); setAsked(false); }}>
        {children}
        {(forced || forcedLevel) && (
          <span className="forced-mark absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-pending text-background" role="img" aria-label={t('explain.forced')}>
            <PenLine className="size-3" aria-hidden />
          </span>
        )}
        {waiting && (
          <span className="asked-mark absolute -right-2 -bottom-2 flex size-5 items-center justify-center rounded-full border border-pending bg-popover" role="img" aria-label={t('ui.waiting')}>
            <Clock className="size-3 text-pending" aria-hidden />
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          ref={panel}
          className="fixed z-30 flex w-72 max-w-[calc(100vw-1rem)] animate-in overflow-y-auto flex-col gap-3 rounded-lg border border-border bg-popover p-4 text-left text-base font-normal whitespace-normal text-foreground shadow-2xl shadow-black/40 fade-in zoom-in-95"
        >
          <h4 className="m-0 font-serif text-lg leading-snug font-semibold">{title}</h4>
          {forcedLevel && level && (
            <Forced text={t('explain.forcedBy', { value: levelValueName(t, forcedLevel.value), computed: levelValueName(t, forcedLevel.computed) })} why={noteOf(level.key)} />
          )}
          {forced && <Forced text={t('explain.forcedBy', { value: forced.value, computed: forced.computed })} why={noteOf(overrideKey)} />}
          {waiting && <p className="m-0 rounded-md border border-pending/50 px-3 py-2 text-sm">{waiting.args['value'] === null ? t('explain.waitingBack') : t('explain.waiting', { value: asking ? String(asking.args['value']) : levelValueName(t, Number(askingLevel?.args['value'])) })}</p>}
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
              {total !== undefined && (
                <li className="total flex justify-between gap-4 border-t-2 border-border py-1.5 font-semibold">
                  <span>{t('explain.total')}</span>
                  <strong className="tabular-nums">{BONUSES.has(target?.kind ?? '') ? signed(total) : total}</strong>
                </li>
              )}
            </ul>
          )}
          {send && overrideKey !== undefined && (
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <input type="text" maxLength={500} className="w-full" aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
              {level && <LevelForce current={level.current} forced={forcedLevel !== undefined} mode={mode} onForce={(value) => force(level.key, value)} />}
              <input type="number" inputMode="numeric" className="w-full tabular-nums" aria-label={t('explain.value')} value={typed} placeholder={forced ? String(forced.value) : t('explain.value')} onChange={(e) => setTyped(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Btn size="sm" variant="primary" disabled={!valid} onClick={() => force(overrideKey, number)}>
                  {t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name: title })}
                </Btn>
                {forced && (
                  <Btn size="sm" variant="outline" onClick={() => force(overrideKey, null)}>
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

/** A value the DM fixed, with the note that says why. */
function Forced({ text, why }: { readonly text: string, readonly why: string | undefined }) {
  const { t } = useI18n();
  return (
    <p className="m-0 rounded-md bg-pending/15 px-3 py-2 text-sm">
      {text}
      {why && <span className="mt-1 block text-muted-foreground">{t('explain.why', { note: why })}</span>}
    </p>
  );
}
