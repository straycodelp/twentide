// What a person picks for their own device: theme, light or dark, text size, motion. Nothing of it reaches the table.
import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { COLOURS } from '@twentide/core';
import { THEME_IDS, THEMES, type Palette, type Theme, type ThemeId } from './themes.ts';

export const MODES = ['system', 'light', 'dark'] as const;
export type Mode = (typeof MODES)[number];
export const SIZES = ['normal', 'large', 'larger'] as const;
export type Size = (typeof SIZES)[number];
export const MOTIONS = ['system', 'off'] as const;
export type Motion = (typeof MOTIONS)[number];

export interface Appearance {
  readonly theme: ThemeId
  readonly mode: Mode
  readonly size: Size
  readonly motion: Motion
}

export const DEFAULT_APPEARANCE: Appearance = { theme: 'tide', mode: 'system', size: 'normal', motion: 'system' };

const STORAGE_KEY = 'twentide.appearance';
const FONT_PERCENT: Readonly<Record<Size, number>> = { normal: 100, large: 112.5, larger: 125 };

const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);

/** A stored choice, with anything unknown replaced by the default: a theme removed in a release does not break the page. */
export function readAppearance(stored: string | null): Appearance {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = stored === null ? {} : JSON.parse(stored);
    if (parsed !== null && typeof parsed === 'object') raw = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: the defaults.
  }
  return {
    theme: oneOf(THEME_IDS, raw['theme'], DEFAULT_APPEARANCE.theme),
    mode: oneOf(MODES, raw['mode'], DEFAULT_APPEARANCE.mode),
    size: oneOf(SIZES, raw['size'], DEFAULT_APPEARANCE.size),
    motion: oneOf(MOTIONS, raw['motion'], DEFAULT_APPEARANCE.motion),
  };
}

/** The variables a theme's palette sets, by name. */
export function variablesOf(theme: Theme, palette: Palette & { readonly arms: Readonly<Record<string, string>> }): Readonly<Record<string, string>> {
  return {
    '--background': palette.background,
    '--card': palette.card,
    '--raise': palette.raise,
    '--border': palette.line,
    '--edge': palette.edge,
    '--foreground': palette.ink,
    '--muted-foreground': palette.muted,
    '--primary': palette.accent,
    '--primary-foreground': palette.accentInk,
    '--error': palette.bad,
    '--success': palette.ok,
    '--signal-ink': palette.signalInk,
    '--pending': palette.pending,
    '--ring': palette.focus,
    '--hole': palette.hole,
    '--peg': palette.peg,
    '--extra': palette.extra,
    '--mark': palette.mark,
    '--font-ui': theme.fonts.ui,
    '--font-name': theme.fonts.name,
    '--radius': `${theme.radius}px`,
    ...Object.fromEntries([...COLOURS, 'white' as const].map((name) => [`--arms-${name}`, palette.arms[name]])),
  };
}

export const isDark = (mode: Mode, prefersDark: boolean): boolean => (mode === 'system' ? prefersDark : mode === 'dark');

/** Puts the appearance on the page. Called before the first render, so nothing flashes. */
export function applyAppearance(appearance: Appearance, prefersDark: boolean, root: HTMLElement = document.documentElement): void {
  const theme = THEMES[appearance.theme];
  const dark = isDark(appearance.mode, prefersDark);
  for (const [name, value] of Object.entries(variablesOf(theme, dark ? theme.dark : theme.light))) root.style.setProperty(name, value);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.style.fontSize = `${FONT_PERCENT[appearance.size]}%`;
  root.dataset['theme'] = theme.id;
  root.dataset['mode'] = dark ? 'dark' : 'light';
  root.dataset['motion'] = appearance.motion;
}

const prefersDark = (): boolean => window.matchMedia('(prefers-color-scheme: dark)').matches;

/** The drawings the theme in use gives to a few parts. */
export const drawingsOf = (appearance: Appearance): Theme['drawings'] => THEMES[appearance.theme].drawings;

interface Context {
  readonly appearance: Appearance
  readonly set: (change: Partial<Appearance>) => void
}

const AppearanceContext = createContext<Context>({ appearance: DEFAULT_APPEARANCE, set: () => {} });

export function loadAppearance(): Appearance {
  const appearance = readAppearance(localStorage.getItem(STORAGE_KEY));
  applyAppearance(appearance, prefersDark());
  return appearance;
}

export function AppearanceProvider({ initial, children }: { readonly initial: Appearance, readonly children: ReactNode }) {
  const [appearance, setAppearance] = useState(initial);
  useEffect(() => {
    applyAppearance(appearance, prefersDark());
    if (appearance.mode !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = (): void => applyAppearance(appearance, query.matches);
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, [appearance]);
  const value = useMemo<Context>(
    () => ({
      appearance,
      set: (change) => {
        const next = { ...appearance, ...change };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setAppearance(next);
      },
    }),
    [appearance],
  );
  return createElement(AppearanceContext.Provider, { value }, children);
}

/** Motion made in code asks this first; what the styles animate is stopped by the styles. */
export const motionOff = (): boolean => document.documentElement.dataset['motion'] === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const useAppearance = (): Context => useContext(AppearanceContext);
