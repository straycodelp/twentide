// Every text of the interface goes through `t()`; each locale has every key (the types enforce it).
import { createContext, createElement, useContext, useMemo, useState, type ReactNode } from 'react';
import { en, type MessageKey } from './en.ts';
import { it } from './it.ts';
import { detectUnit, formatDistance, type Unit } from './units.ts';

export const LOCALES = { en, it } as const;
export type Locale = keyof typeof LOCALES;

export type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

export function translate(locale: Locale): Translate {
  return (key, params) => LOCALES[locale][key].replace(/\{(\w+)\}/g, (whole, name: string) => String(params?.[name] ?? whole));
}

const STORAGE_KEY = 'twentide.locale';
const UNIT_KEY = 'twentide.unit';

export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  if (stored === 'en' || stored === 'it') return stored;
  return languages.some((l) => l.toLowerCase().startsWith('it')) ? 'it' : 'en';
}

interface I18n {
  readonly locale: Locale
  readonly t: Translate
  readonly setLocale: (locale: Locale) => void
  readonly unit: Unit
  readonly setUnit: (unit: Unit) => void
  /** A distance given in feet, as this device shows it. */
  readonly distance: (feet: number) => string
}

const Context = createContext<I18n>({
  locale: 'en',
  t: translate('en'),
  setLocale: () => {},
  unit: 'ft',
  setUnit: () => {},
  distance: (feet) => formatDistance(feet, 'ft'),
});

export function I18nProvider({ children }: { readonly children: ReactNode }) {
  const [locale, setState] = useState<Locale>(() => detectLocale(localStorage.getItem(STORAGE_KEY), navigator.languages));
  // Until a unit is chosen, it follows the language.
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(UNIT_KEY));
  const value = useMemo<I18n>(() => {
    const unit = detectUnit(chosen, locale);
    return {
      locale,
      t: translate(locale),
      setLocale: (next) => {
        localStorage.setItem(STORAGE_KEY, next);
        document.documentElement.lang = next;
        setState(next);
      },
      unit,
      setUnit: (next) => {
        localStorage.setItem(UNIT_KEY, next);
        setChosen(next);
      },
      distance: (feet) => formatDistance(feet, unit, locale),
    };
  }, [locale, chosen]);
  return createElement(Context.Provider, { value }, children);
}

export const useI18n = (): I18n => useContext(Context);

export type { MessageKey };
export { UNITS, type Unit } from './units.ts';
