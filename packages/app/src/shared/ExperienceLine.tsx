// A character's experience points in the head of its sheet: the total, the threshold of the next level, and a pencil to correct it.
import { experienceFloor, experienceOf, levelsDue, MAX_EXPERIENCE, nextLevelAt, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { CorrectValue } from './CorrectValue.tsx';
import type { Send } from './Play.tsx';

export function ExperienceLine({ character, send, disabled }: { readonly character: Character, readonly send: Send | undefined, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  const total = experienceOf(character);
  const next = nextLevelAt(character);
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
      <span>
        <strong className="font-semibold text-foreground tabular-nums">{t('xp.total', { total })}</strong> · {levelsDue(character) > 0 ? t('level.due') : next === null ? t('xp.last') : t('xp.next', { next })}
      </span>
      <CorrectValue
        character={character.id}
        name={t('xp.sheet')}
        field={{ field: 'experience' }}
        current={total}
        min={experienceFloor(character)}
        max={MAX_EXPERIENCE}
        send={send}
        disabled={disabled}
        always
      />
    </div>
  );
}
