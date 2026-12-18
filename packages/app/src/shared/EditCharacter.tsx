// The pieces of a sheet that turn into inputs while it is being edited: the name, species and background, the base
// scores, and the texts.
import { useState } from 'react';
import type { AbilityKey, Character } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { Btn } from '../ui/kit.tsx';
import { ContentSelect } from './ContentSelect.tsx';
import type { Send } from './Play.tsx';

export const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const MAX_NAME = 80;
const MAX_TEXT = 20_000;
const MIN_SCORE = 1;
const MAX_SCORE = 30;

interface Edit {
  readonly character: Character
  readonly send: Send
  readonly disabled?: boolean | undefined
}

export type TextField = 'name' | 'backstory' | 'appearance' | 'notes';

export function TextEdit({ character, field, send, disabled }: Edit & { readonly field: TextField }) {
  const { t } = useI18n();
  const stored = field === 'name' ? character.name : character.text[field];
  const [value, setValue] = useState(stored);
  const valid = field === 'name' ? value.trim().length > 0 : true;
  const changed = value !== stored;
  const save = (): void => send('setText', { character: character.id, field, value: field === 'name' ? value.trim() : value });
  const input =
    field === 'name' ? (
      <input value={value} maxLength={MAX_NAME} aria-label={t('edit.name')} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && valid && changed && !disabled && save()} />
    ) : (
      <textarea rows={4} value={value} maxLength={MAX_TEXT} aria-label={t(`edit.${field}` as MessageKey)} onChange={(e) => setValue(e.target.value)} />
    );
  return (
    <div className="flex flex-col items-start gap-2 [&_input]:w-full [&_textarea]:w-full">
      {input}
      {changed && (
        <Btn size="sm" variant="primary" disabled={disabled || !valid} onClick={save}>
          {t('common.save')}
        </Btn>
      )}
    </div>
  );
}

export function OriginsEdit({ character, send, disabled }: Edit) {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex flex-wrap gap-2 [&_label]:m-0 [&_label]:min-w-40 [&_label]:flex-1">
      <label>
        {t('dm.chars.species')}
        <ContentSelect kind="species" value={character.species} onChange={(id) => !disabled && send('setSpecies', { character: character.id, species: id })} />
      </label>
      <label>
        {t('dm.chars.background')}
        <ContentSelect kind="background" value={character.background ?? ''} allowNone onChange={(id) => !disabled && send('setBackground', { character: character.id, background: id || null })} />
      </label>
    </div>
  );
}

export function ScoresEdit({ character, send, disabled }: Edit) {
  const { t } = useI18n();
  const [scores, setScores] = useState<Record<AbilityKey, string>>(() => Object.fromEntries(ABILITIES.map((a) => [a, String(character.abilities[a])])) as Record<AbilityKey, string>);
  const parsed = ABILITIES.map((a) => Number(scores[a]));
  const valid = parsed.every((n) => Number.isInteger(n) && n >= MIN_SCORE && n <= MAX_SCORE);
  const changed = ABILITIES.some((a) => scores[a] !== String(character.abilities[a]));
  return (
    <div className="mt-4 flex flex-col items-start gap-2">
      <p className="m-0 text-sm text-muted-foreground">{t('edit.scores')}</p>
      <div className="grid w-full grid-cols-3 gap-2 sm:grid-cols-6 [&_label]:m-0">
        {ABILITIES.map((a) => (
          <label key={a}>
            {t(`ability.${a}` as MessageKey)}
            <input className="w-full text-center tabular-nums" type="number" inputMode="numeric" min={MIN_SCORE} max={MAX_SCORE} value={scores[a]} onChange={(e) => setScores({ ...scores, [a]: e.target.value })} />
          </label>
        ))}
      </div>
      {changed && (
        <Btn size="sm" variant="primary" disabled={disabled || !valid} onClick={() => send('setAbilities', { character: character.id, abilities: Object.fromEntries(ABILITIES.map((a, i) => [a, parsed[i]])) })}>
          {t('common.save')}
        </Btn>
      )}
    </div>
  );
}
