import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en.ts';
import { detectLocale, translate } from '../src/i18n/index.ts';
import { it as italian } from '../src/i18n/it.ts';

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).toSorted();

describe('locales', () => {
  it('use the same placeholders in every text', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(italian[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it('fill placeholders and follow the browser language unless chosen', () => {
    expect(translate('it')('join.campaign', { name: 'Keep' })).toBe('Campagna: Keep');
    expect(detectLocale(null, ['it-IT', 'en'])).toBe('it');
    expect(detectLocale('en', ['it-IT'])).toBe('en');
    expect(detectLocale(null, ['fr'])).toBe('en');
  });
});
