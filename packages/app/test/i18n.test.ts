import { createHandlers, srdEngine } from '@twentide/core';
import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en.ts';
import { detectLocale, translate } from '../src/i18n/index.ts';
import { it as italian } from '../src/i18n/it.ts';
import { detectUnit, formatDistance } from '../src/i18n/units.ts';

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).toSorted();

describe('locales', () => {
  it('use the same placeholders in every text', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(italian[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it('name every command, as the history shows it', () => {
    const types = Object.keys(createHandlers(srdEngine, srdEngine.loadPacks([])));
    expect(types.filter((type) => !Object.hasOwn(en, `command.${type}`))).toEqual([]);
  });

  it('fill placeholders and follow the browser language unless chosen', () => {
    expect(translate('it')('join.campaign', { name: 'Keep' })).toBe('Campagna: Keep');
    expect(detectLocale(null, ['it-IT', 'en'])).toBe('it');
    expect(detectLocale('en', ['it-IT'])).toBe('en');
    expect(detectLocale(null, ['fr'])).toBe('en');
  });
});

describe('distances', () => {
  it('show feet as metres at 1.5 m for 5 ft, as the Italian books do', () => {
    expect(formatDistance(30, 'm')).toBe('9 m');
    expect(formatDistance(5, 'm')).toBe('1.5 m');
    expect(formatDistance(5, 'm', 'it')).toBe('1,5 m');
    expect(formatDistance(60, 'm')).toBe('18 m');
    expect(formatDistance(120, 'm')).toBe('36 m');
    expect(formatDistance(10, 'm')).toBe('3 m');
    expect(formatDistance(30, 'ft')).toBe('30 ft');
  });

  it('follow the language until a unit is chosen', () => {
    expect(detectUnit(null, 'it')).toBe('m');
    expect(detectUnit(null, 'en')).toBe('ft');
    expect(detectUnit('ft', 'it')).toBe('ft');
    expect(detectUnit('furlong', 'it')).toBe('m');
  });
});
