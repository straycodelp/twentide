// The end of a rest. A long one also takes the charges rolled by hand for the items that get them back by a die.
import { useState } from 'react';
import { goesAt, rollRange, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { typed, type Send } from './Play.tsx';

export function RestDialog({ character, mode, title, send, onClose }: {
  readonly character: Character
  readonly mode: 'short' | 'long'
  readonly title: string
  readonly send: Send
  readonly onClose: () => void
}) {
  const { t, locale } = useI18n();
  const { nameOf, rules } = useContent();
  const [rolls, setRolls] = useState<Readonly<Record<string, string>>>({});
  const kind = mode === 'short' ? 'shortRest' : 'longRest';
  const going = Object.values(character.inventory).filter((item) => goesAt(item, character.id, kind));
  const gone = going.reduce((counts, { entry, quantity }) => counts.set(entry, (counts.get(entry) ?? 0) + quantity), new Map<string, number>());
  const goneText = [...gone].map(([entry, n]) => `${nameOf(entry, locale)}${n > 1 ? ` ×${n}` : ''}`).toSorted((a, b) => a.localeCompare(b)).join(', ');
  const rolled = mode === 'short' ? [] : Object.entries(character.inventory).flatMap(([id, item]) => {
    if (going.includes(item)) return [];
    const regains = item.used > 0 ? (rules.charges(item.entry)?.regains ?? null) : null;
    const range = regains === null ? null : rollRange(regains);
    if (range === null) return [];
    const value = rolls[id] ?? '';
    const number = typed(value, range.min, range.max);
    return [{ id, name: nameOf(item.entry, locale), ...range, value, number, bad: value.trim() !== '' && number === null }];
  });
  const finish = (): void => {
    const told = rolled.flatMap((r) => (r.number === null ? [] : [[r.id, r.number] as const]));
    send(kind, { character: character.id, ...(told.length > 0 && { regained: Object.fromEntries(told) }) });
    onClose();
  };
  return (
    <Overlay open onClose={onClose} title={`${title} · ${character.name}`}>
      <div className="mx-auto flex max-w-md flex-col gap-3 text-base leading-relaxed">
        <p className="m-0">{t(mode === 'short' ? 'qa.shortRest' : 'qa.longRest')}</p>
        {going.length > 0 && <p className="m-0">{t('rest.goes', { items: goneText })}</p>}
        {rolled.map((r) => (
          <label key={r.id} className="m-0 flex flex-row flex-wrap items-center justify-between gap-2 text-base">
            <span className="min-w-0 flex-1">{t('rest.rolled', { name: r.name, min: r.min, max: r.max })}</span>
            <input
              className={`h-11 w-20 rounded-md border bg-background px-3 text-foreground tabular-nums ${r.bad ? 'border-error' : 'border-border'}`}
              type="number"
              inputMode="numeric"
              min={r.min}
              max={r.max}
              aria-invalid={r.bad}
              value={r.value}
              onChange={(e) => setRolls({ ...rolls, [r.id]: e.target.value })}
            />
          </label>
        ))}
        {rolled.length > 0 && <p className="m-0 text-sm text-muted-foreground">{t('rest.rolledHint')}</p>}
        <Btn variant="primary" className="min-h-14" disabled={rolled.some((r) => r.bad)} onClick={finish}>
          {t(mode === 'short' ? 'qa.finishShort' : 'qa.finishLong')}
        </Btn>
      </div>
    </Overlay>
  );
}
