// Adding monsters to the fight: copies numbered after those already there, armor class and hit points proposed from the
// manual's entry and changed before adding.
import { useState } from 'react';
import { MAX_MONSTER_COPIES, type Combat, type DmView, type MonsterRevealSetting } from '@twentide/core';
import { combatantId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { EntryPicker } from '../shared/EntryPicker.tsx';
import { ReadStatBlock } from '../shared/ReadStatBlock.tsx';
import { Btn, Stepper } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { numberedNames } from './numbering.ts';
import { FIELD } from '../ui/field.ts';

const MAX_INITIATIVE = 99;
const MAX_NUMBER = 1000;
const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';
const REVEALS: readonly MonsterRevealSetting[] = ['hidden', 'name', 'band'];

/** What a number field holds: null when empty, undefined when it is not a whole number in range. */
export function typedNumber(text: string, min: number, max: number): number | null | undefined {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

function NumberField({ label, value, onChange, min, max, className }: {
  readonly label: string
  readonly value: string
  readonly onChange: (text: string) => void
  readonly min: number
  readonly max: number
  readonly className?: string
}) {
  return (
    <label className={LABEL}>
      {label}
      <input className={`${FIELD} tabular-nums ${className ?? 'w-24'}`} type="number" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function AddMonster({ view, combat, run, onAdded }: { readonly view: DmView, readonly combat: Combat, readonly run: Run, readonly onAdded: () => void }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const [name, setName] = useState('');
  const [fromBook, setFromBook] = useState(false);
  const [entry, setEntry] = useState('');
  const [count, setCount] = useState(1);
  const [ac, setAc] = useState('');
  const [hp, setHp] = useState('');
  const [initiative, setInitiative] = useState('');
  const [reveal, setReveal] = useState<MonsterRevealSetting>(view.state.campaign.settings.monsterReveal ?? 'name');
  const [added, setAdded] = useState(0);

  const base = name.trim() || (fromBook && entry ? content.nameOf(entry, locale) : '');
  const armor = typedNumber(ac, 0, MAX_NUMBER);
  const points = typedNumber(hp, 1, MAX_NUMBER * 100);
  const first = typedNumber(initiative, -MAX_INITIATIVE, MAX_INITIATIVE);
  const valid = base !== '' && armor !== undefined && points !== undefined && first !== undefined;

  const pick = (id: string): void => {
    setEntry(id);
    if (id === '') return;
    const proposed = content.monsterNumbers(id);
    setAc(proposed.ac === null ? '' : String(proposed.ac));
    setHp(proposed.maxHp === null ? '' : String(proposed.maxHp));
  };

  const add = (): void => {
    if (!valid) return;
    const existing = Object.values(combat.combatants).flatMap((c) => (c.kind === 'monster' ? [c.name] : []));
    const combatants = numberedNames(base, count, existing).map((copy) => ({
      kind: 'monster',
      id: combatantId(),
      name: copy,
      monster: fromBook && entry ? entry : null,
      ac: armor,
      maxHp: points,
      reveal,
    }));
    void run('addCombatant', { combat: combat.id, combatants, initiative: first }).then((done) => done && onAdded());
    setName('');
    setInitiative('');
    setCount(1);
    setEntry('');
    setAc('');
    setHp('');
    setAdded(added + 1);
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <label className={LABEL}>
        {t('fight.monsterName')}
        <input className={FIELD} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={fromBook && entry ? content.nameOf(entry, locale) : ''} />
      </label>
      <label className="m-0 flex min-h-11 flex-row items-center gap-2 text-base text-foreground">
        <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={fromBook} onChange={(e) => setFromBook(e.target.checked)} />
        {t('fight.fromBook')}
      </label>
      {fromBook && <EntryPicker key={added} label={t('fight.searchMonster')} kinds={['monster']} value={entry} onChange={pick} />}
      {fromBook && entry !== '' && <ReadStatBlock id={entry} />}
      <div className="flex flex-wrap items-end gap-3">
        <NumberField label={t('fight.ac')} value={ac} onChange={setAc} min={0} max={MAX_NUMBER} />
        <NumberField label={t('fight.hp')} value={hp} onChange={setHp} min={1} max={MAX_NUMBER * 100} />
        <NumberField label={t('fight.initiative')} value={initiative} onChange={setInitiative} min={-MAX_INITIATIVE} max={MAX_INITIATIVE} className="w-28" />
      </div>
      <div className={LABEL}>
        {t('fight.copies')}
        <Stepper value={count} min={1} max={MAX_MONSTER_COPIES} onChange={setCount} label={t('fight.copies')} />
      </div>
      <label className={LABEL}>
        {t('fight.reveal')}
        <select className={FIELD} value={reveal} onChange={(e) => setReveal(e.target.value as MonsterRevealSetting)}>
          {REVEALS.map((level) => (
            <option key={level} value={level}>
              {t(`fight.reveal.${level}`)}
            </option>
          ))}
        </select>
      </label>
      {reveal === 'band' && points === null && <p className="m-0 text-sm text-pending">{t('fight.bandNeedsHp')}</p>}
      <Btn type="submit" variant="outline" className="self-start" disabled={!valid}>
        {t('fight.addMonster')}
      </Btn>
    </form>
  );
}
