// The data a character is built from: name, scores, species, background and texts.
import { useState } from 'react';
import type { AbilityKey, Character } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ContentSelect } from './ContentSelect.tsx';
import type { Send } from './Play.tsx';

const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const MAX_NAME = 80;
const MAX_TEXT = 20_000;
const MIN_SCORE = 1;
const MAX_SCORE = 30;
const TEXTS = ['backstory', 'appearance', 'notes'] as const;

interface Props {
  readonly character: Character
  readonly send: Send
  readonly disabled?: boolean | undefined
  /** Scores, species and background too; otherwise only the name and texts. */
  readonly build: boolean
}

export function EditCharacter({ character, send, disabled, build }: Props) {
  const { t } = useI18n();
  return (
    <details className="help">
      <summary>{t('edit.title')}</summary>
      <TextField character={character} field="name" send={send} disabled={disabled} />
      {build && <Origins character={character} send={send} disabled={disabled} />}
      {build && <Scores character={character} send={send} disabled={disabled} />}
      {TEXTS.map((field) => (
        <TextField key={field} character={character} field={field} send={send} disabled={disabled} />
      ))}
    </details>
  );
}

function TextField({ character, field, send, disabled }: {
  readonly character: Character
  readonly field: 'name' | (typeof TEXTS)[number]
  readonly send: Send
  readonly disabled?: boolean | undefined
}) {
  const { t } = useI18n();
  const stored = field === 'name' ? character.name : character.text[field];
  const [value, setValue] = useState(stored);
  const label = t(`edit.${field}` as MessageKey);
  const valid = field === 'name' ? value.trim().length > 0 : true;
  return (
    <div className="edit-field">
      <label>
        {label}
        {field === 'name' ? (
          <input value={value} maxLength={MAX_NAME} onChange={(e) => setValue(e.target.value)} />
        ) : (
          <textarea rows={3} value={value} maxLength={MAX_TEXT} onChange={(e) => setValue(e.target.value)} />
        )}
      </label>
      <button disabled={disabled || !valid || value === stored} onClick={() => send('setText', { character: character.id, field, value: field === 'name' ? value.trim() : value })}>
        {t('common.save')}
      </button>
    </div>
  );
}

function Origins({ character, send, disabled }: { readonly character: Character, readonly send: Send, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  return (
    <div className="edit-field">
      <label>
        {t('dm.chars.species')}
        <ContentSelect kind="species" value={character.species} onChange={(id) => !disabled && send('setSpecies', { character: character.id, species: id })} />
      </label>
      <label>
        {t('dm.chars.background')}
        <ContentSelect
          kind="background"
          value={character.background ?? ''}
          allowNone
          onChange={(id) => !disabled && send('setBackground', { character: character.id, background: id || null })}
        />
      </label>
    </div>
  );
}

function Scores({ character, send, disabled }: { readonly character: Character, readonly send: Send, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  const [scores, setScores] = useState<Record<AbilityKey, string>>(() => ({
    str: String(character.abilities.str),
    dex: String(character.abilities.dex),
    con: String(character.abilities.con),
    int: String(character.abilities.int),
    wis: String(character.abilities.wis),
    cha: String(character.abilities.cha),
  }));
  const parsed = ABILITIES.map((a) => Number(scores[a]));
  const valid = parsed.every((n) => Number.isInteger(n) && n >= MIN_SCORE && n <= MAX_SCORE);
  const changed = ABILITIES.some((a) => scores[a] !== String(character.abilities[a]));
  return (
    <div className="edit-field">
      <p className="muted small">{t('edit.scores')}</p>
      <div className="row abilities-form">
        {ABILITIES.map((a) => (
          <label key={a}>
            {t(`ability.${a}` as MessageKey)}
            <input type="number" inputMode="numeric" min={MIN_SCORE} max={MAX_SCORE} value={scores[a]} onChange={(e) => setScores({ ...scores, [a]: e.target.value })} />
          </label>
        ))}
      </div>
      <button
        disabled={disabled || !valid || !changed}
        onClick={() => send('setAbilities', { character: character.id, abilities: Object.fromEntries(ABILITIES.map((a, i) => [a, parsed[i]])) })}
      >
        {t('common.save')}
      </button>
    </div>
  );
}
