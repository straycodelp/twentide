// Corrections of what a class gave: the hit points rolled at each level, and the subclass.
import { useState } from 'react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, SectionTitle } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import type { Send } from './Play.tsx';
import { useRepairMode } from './repair-context.ts';

const NONE = '';

interface Props {
  readonly character: Character
  readonly send: Send
  readonly disabled?: boolean | undefined
}

export function ClassCorrections({ character, send, disabled }: Props) {
  const { t } = useI18n();
  return (
    <div className="mt-6 flex flex-col gap-4">
      <SectionTitle>{t('correct.classes')}</SectionTitle>
      {character.classes.map((c) => (
        <ClassRow key={c.class} cls={c} character={character} send={send} disabled={disabled} />
      ))}
    </div>
  );
}

function ClassRow({ cls, character, send, disabled }: Props & { readonly cls: Character['classes'][number] }) {
  const { t, locale } = useI18n();
  const { idsOfKind, parentOf, nameOf } = useContent();
  const mode = useRepairMode();
  const [picked, setPicked] = useState(cls.subclass ?? NONE);
  const name = nameOf(cls.class, locale);
  const label = t(mode === 'ask' ? 'explain.ask' : 'explain.force', { name: t('correct.subclassOf', { name }) });
  const subclasses = idsOfKind('subclass');
  const own = subclasses.filter((id) => parentOf(id) === cls.class);
  const others = subclasses.filter((id) => parentOf(id) !== cls.class);
  const option = (id: string) => (
    <option key={id} value={id}>
      {nameOf(id, locale)}
    </option>
  );
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <strong className="font-serif text-lg">{name}</strong>
      <div className="flex flex-wrap items-center gap-2">
        <select className="h-11 rounded-md border border-border bg-background px-3 text-foreground" aria-label={t('correct.field.subclass')} value={picked} onChange={(e) => setPicked(e.target.value)}>
          <option value={NONE}>{t('common.none')}</option>
          {own.map(option)}
          {/* Still offered: the DM may want one the rules contest. */}
          <optgroup label={t('correct.otherSubclasses')}>{others.map(option)}</optgroup>
        </select>
        <Btn variant="outline" disabled={disabled || picked === (cls.subclass ?? NONE)} onClick={() => send('correct', { character: character.id, field: 'subclass', class: cls.class, subclass: picked === NONE ? null : picked })}>
          {label}
        </Btn>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {cls.hpRolls.map((roll, i) => (
          <li key={i} className="flex items-center gap-1 rounded-md border border-border pl-2 text-sm">
            <span className="text-muted-foreground">{t('correct.levelRoll', { level: i + 1 })}</span>
            <strong className="tabular-nums">{roll}</strong>
            <CorrectValue character={character.id} name={t('correct.rollOf', { name, level: i + 1 })} field={{ field: 'hpRoll', class: cls.class, level: i + 1 }} current={roll} min={1} max={12} counter={false} send={send} disabled={disabled} />
          </li>
        ))}
      </ul>
    </div>
  );
}
