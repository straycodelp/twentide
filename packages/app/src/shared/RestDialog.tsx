// The end of a rest. A long one also takes the charges rolled by hand for the items that get them back by a die.
import { useState } from 'react';
import { goesAt, rollRange, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay, Warning } from '../ui/kit.tsx';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import { isDown } from './DeathSaves.tsx';
import { typed, type Send } from './Play.tsx';
import { restGains, type Gain } from './rest-gains.ts';

export function RestDialog({ character, mode, title, send, onClose, fighting = false }: {
  readonly character: Character
  readonly mode: 'short' | 'long'
  readonly title: string
  readonly send: Send
  readonly onClose: () => void
  readonly fighting?: boolean
}) {
  const { t, locale } = useI18n();
  const kind = mode === 'short' ? 'shortRest' : 'longRest';
  const { nameOf, rules, derive } = useContent();
  const sheet = derive(character);
  const back = sheet === null ? [] : restGains(character, sheet, kind);
  const [rolls, setRolls] = useState<Readonly<Record<string, string>>>({});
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
  const nameOfGain = (g: Gain): string => {
    switch (g.what) {
      case 'hp': return t('sheet.hp');
      case 'exhaustion': return t('play.exhaustionTitle');
      case 'slots': return `${t('sheet.slots')}, ${t('sheet.slotLevel', { level: String(g.level) }).toLowerCase()}`;
      case 'pact': return t('play.pactSlots', { level: String(g.level) });
      case 'hitDice': return `${t('play.hitDice')} ${g.die}`;
      case 'resource': return resourceName(t, (id) => nameOf(id, locale), g.resource);
    }
  };
  const finish = (): void => {
    const told = rolled.flatMap((r) => (r.number === null ? [] : [[r.id, r.number] as const]));
    send(kind, { character: character.id, ...(told.length > 0 && { regained: Object.fromEntries(told) }) });
    onClose();
  };
  return (
    <Overlay open onClose={onClose} title={`${title} · ${character.name}`}>
      <div className="mx-auto flex max-w-md flex-col gap-3 text-base leading-relaxed">
        {fighting && <Warning>{t('rest.inFight')}</Warning>}
        {sheet && isDown(character, sheet) && <Warning>{t('rest.down')}</Warning>}
        {back.length === 0 ? (
          <p className="m-0">{t('rest.nothing')}</p>
        ) : (
          <div>
            <h3 className="m-0 text-base font-semibold">{t('rest.back')}</h3>
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              {back.map((g) => (
                <li key={g.what === 'resource' ? g.resource.id : `${g.what}${g.what === 'slots' ? g.level : g.what === 'hitDice' ? g.die : ''}`} className="flex justify-between gap-3 border-b border-border/60 py-1.5 last:border-b-0">
                  <span>{nameOfGain(g)}</span>
                  <strong className="font-semibold tabular-nums">{'from' in g ? `${g.from} → ${g.to}` : g.count === null ? t('rest.some') : `+${g.count}`}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
        {mode === 'short' && <p className="m-0 text-sm text-muted-foreground">{t('rest.hitDiceFirst')}</p>}
        {going.length > 0 && <p className="m-0">{t('rest.goes', { items: goneText })}</p>}
        {rolled.map((r) => (
          <label key={r.id} className="m-0 flex flex-row flex-wrap items-center justify-between gap-2 text-base">
            <span className="min-w-0 flex-1">{t('rest.rolled', { name: r.name, min: r.min, max: r.max })}</span>
            <input
              className={`h-11 w-20 rounded-md border bg-background px-3 text-foreground tabular-nums ${r.bad ? 'border-error' : 'border-edge'}`}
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
