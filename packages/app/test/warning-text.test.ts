import { describe, expect, it } from 'vitest';
import { translate } from '../src/i18n/index.ts';
import { staleParams } from '../src/shared/key-label.ts';

const say = (key: string, was: number, now: number): string => {
  const t = translate('en');
  return t('warn.overrideStale', staleParams(t, (id) => `[${id}]`, { key, was, now }, 'en'));
};

describe('the warning of a forced value whose computation changed', () => {
  it('names the number instead of its key', () => {
    expect(say('ac', 12, 13)).toBe('Corrected by the DM: Armor class. The computation went from 12 to 13.');
  });

  it('says proficiency levels as words', () => {
    expect(say('skillLevel.srd52:skill/arcana', 2, 3)).toBe('Corrected by the DM: [srd52:skill/arcana]: Proficiency. The computation went from Proficiency to Expertise.');
  });
});
