// A number of the sheet that opens on what it is made of; for the DM it also takes a fixed value.
import { Clock, PenLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Character, DerivedSheet, ExplainTarget, ProficiencyLevel } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import { useAsked } from './asked-context.ts';
import { useContent } from './content-context.ts';
import { LevelForce } from './LevelForce.tsx';
import type { Send } from './Play.tsx';
import { RollTold } from './RollMark.tsx';
import type { RollMark } from './roll-mark.ts';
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
  /** How the roll of this number is made, when not as usual. */
  readonly roll?: RollMark | null | undefined
  /** What can be done with the number, before what it is made of. */
  readonly top?: ((close: () => void) => ReactNode) | undefined
  /** What the correction is of, when it is not the number itself. */
  readonly correctName?: string | undefined
  readonly children: ReactNode
}

/** The numbers the sheet writes with their sign. */
const BONUSES: ReadonlySet<string> = new Set(['initiative', 'save', 'skill', 'attack', 'spellAttack']);

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function Explain({ character, sheet, title, target, overrideKey, level, send, className = 'stat', block = false, roll, top, correctName = title, children }: Props) {
  const { t } = useI18n();
  const forcedOf = (key: string | undefined) => (key === undefined || !Object.hasOwn(sheet.overridden, key) ? undefined : sheet.overridden[key]);
  const forced = forcedOf(overrideKey);
  const forcedLevel = forcedOf(level?.key);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [asked, setAsked] = useState(false);
  const mode = useRepairMode();
  const asking = useAsked('setOverride', { key: overrideKey });
  const askingLevel = useAsked('setOverride', { key: level?.key });
  const waiting = asking ?? askingLevel;
  const noteOf = (key: string | undefined) => (key === undefined ? undefined : character.overrides[key]?.note);

  const number = Number(typed);
  const valid = typed.trim() !== '' && Number.isInteger(number);
  const force = (key: string | undefined, value: number | null, close: () => void): void => {
    if (!send || key === undefined) return;
    const text = note.trim();
    send('setOverride', { character: character.id, key, value, ...(text !== '' && value !== null && { note: text }) });
    setTyped('');
    setNote('');
    if (mode === 'ask') setAsked(true);
    else close();
  };

  return (
    <Popover
      as="span"
      className={block ? 'block' : 'inline-block'}
      title={title}
      trigger={({ open, toggle }) => (
        <button type="button" className={cn('explain-button', className, (forced || forcedLevel) && 'forced', block && 'w-full')} aria-expanded={open} onClick={() => { setAsked(false); toggle(); }}>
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
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-3">
          {top?.(close)}
          {forcedLevel && level && (
            <Forced text={t('explain.forcedBy', { value: levelValueName(t, forcedLevel.value), computed: levelValueName(t, forcedLevel.computed) })} why={noteOf(level.key)} />
          )}
          {forced && <Forced text={t('explain.forcedBy', { value: forced.value, computed: forced.computed })} why={noteOf(overrideKey)} />}
          {waiting && <p className="m-0 rounded-md border border-pending/50 px-3 py-2 text-sm">{waiting.args['value'] === null ? t('explain.waitingBack') : t('explain.waiting', { value: asking ? String(asking.args['value']) : levelValueName(t, Number(askingLevel?.args['value'])) })}</p>}
          {roll && <RollTold mark={roll} />}
          {target && <Breakdown character={character} target={target} computed={forced?.computed} />}
          {send && overrideKey !== undefined && (
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              {level && <LevelForce current={level.current} forced={forcedLevel !== undefined} mode={mode} onForce={(value) => force(level.key, value, close)} />}
              <input type="number" inputMode="numeric" className="w-full tabular-nums" aria-label={t('explain.value')} value={typed} placeholder={forced ? String(forced.value) : t('explain.value')} onChange={(e) => setTyped(e.target.value)} />
              <input type="text" maxLength={500} className="w-full" aria-label={t('explain.note')} placeholder={t('explain.note')} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Btn size="sm" variant="primary" disabled={!valid} onClick={() => force(overrideKey, number, close)}>
                  {t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name: correctName })}
                </Btn>
                {forced && (
                  <Btn size="sm" variant="outline" onClick={() => force(overrideKey, null, close)}>
                    {t(mode === 'ask' ? 'explain.askRemove' : 'explain.remove', { name: correctName })}
                  </Btn>
                )}
              </div>
              {asked && <p className="m-0 text-sm text-muted-foreground" role="status">{t('explain.asked')}</p>}
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}

/** What the number is made of; a forced one still shows the total it would have. */
function Breakdown({ character, target, computed }: { readonly character: Character, readonly target: ExplainTarget, readonly computed: number | undefined }) {
  const { t, locale } = useI18n();
  const { explain, nameOf } = useContent();
  const explained = explain(character, target);
  if (!explained?.parts) return null;
  const total = computed ?? explained.total;
  const refText = (ref: string | null): string => (ref === null ? '' : ABILITIES.includes(ref) ? t(`abilityName.${ref}` as MessageKey) : nameOf(ref, locale));
  return (
    <ul className="m-0 flex list-none flex-col p-0 text-sm">
      {explained.parts.map((p, i) => (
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
          <strong className="tabular-nums">{BONUSES.has(target.kind) ? signed(total) : total}</strong>
        </li>
      )}
    </ul>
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
