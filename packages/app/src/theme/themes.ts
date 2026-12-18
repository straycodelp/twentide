// Themes as data: the colours of each mode, the shades of a character's ten colours, the fonts, the shapes, and
// which drawing a few parts use. A screen never asks which theme is on: it reads the variables set from this.
import type { Colour, Pattern, SecondColour } from '@twentide/core';

export const THEME_IDS = ['heraldic', 'table', 'chart', 'ember'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** The drawings a theme picks from, for the parts that differ in shape and not only in colour. */
export interface Drawings {
  /** Hit points: a bar, a row of pegs, or a graduated scale. */
  readonly hitPoints: 'bar' | 'pegs' | 'scale'
  /** What a character is recognised by: a round token, a hexagon or a shield. */
  readonly mark: 'token' | 'hex' | 'shield'
  /** What a spell slot looks like. */
  readonly slot: 'dot' | 'hex' | 'shield'
  /** How a character stands at the head of its sheet and of its card: its mark, or a banner hung from the top edge. */
  readonly head: 'mark' | 'banner'
}

/** What a mode gives: every colour a screen uses, by role. */
export interface Palette {
  readonly background: string
  readonly card: string
  readonly raise: string
  readonly line: string
  readonly ink: string
  readonly muted: string
  readonly accent: string
  readonly accentInk: string
  readonly bad: string
  readonly ok: string
  readonly pending: string
  readonly focus: string
  /** An empty peg, slot or bar: drawn with an outline of `muted`, since it differs little from the card. */
  readonly hole: string
  /** A full one, and whatever marks the place: the tab in use, the turn. */
  readonly peg: string
  /** What marks the place with a line or a dot: the tab in use, a proficiency. The accent is for filled surfaces. */
  readonly mark: string
  /** Temporary points, and what is added to them. */
  readonly extra: string
}

/** The shade of each colour name, on this mode's cards. */
export type ArmsShades = Readonly<Record<SecondColour, string>>;

export interface Theme {
  readonly id: ThemeId
  readonly fonts: { readonly ui: string, readonly name: string }
  /** Corners, in px. */
  readonly radius: number
  readonly drawings: Drawings
  readonly dark: Palette & { readonly arms: ArmsShades }
  readonly light: Palette & { readonly arms: ArmsShades }
}

const SANS = ', system-ui, sans-serif';
const SERIF = ', Georgia, serif';

/** Shades for the ten colours: lighter on dark cards, deeper on light ones. */
const armsDark: ArmsShades = {
  blue: '#6f9bf0', red: '#f0786e', green: '#58c47f', purple: '#b08af0', orange: '#f0a050',
  teal: '#45c4c0', pink: '#f08ab8', gold: '#e8bd45', brown: '#c9946a', slate: '#a3adbd', white: '#f4f5f7',
};
const armsLight: ArmsShades = {
  blue: '#1f56b8', red: '#b3261e', green: '#1b6b3a', purple: '#6b3fb5', orange: '#a8520c',
  teal: '#0e6f6c', pink: '#b02e6a', gold: '#7d5a00', brown: '#7a4a24', slate: '#4a5468', white: '#ffffff',
};

export const THEMES: Readonly<Record<ThemeId, Theme>> = {
  heraldic: {
    id: 'heraldic',
    fonts: { ui: `'Atkinson Hyperlegible Next'${SANS}`, name: `'Spectral'${SERIF}` },
    radius: 8,
    drawings: { hitPoints: 'bar', mark: 'shield', slot: 'shield', head: 'banner' },
    dark: {
      background: '#15171c', card: '#1d2027', raise: '#282c35', line: '#383d49', ink: '#f1f3f6', muted: '#a7aebb',
      accent: '#2b57a7', accentInk: '#ffffff', bad: '#ff8577', ok: '#7bcf95', pending: '#e0a526', focus: '#ffffff',
      hole: '#383d49', peg: '#86aef5', mark: '#86aef5', extra: '#8fd3e8', arms: armsDark,
    },
    light: {
      background: '#e4e7ec', card: '#ffffff', raise: '#f1f3f6', line: '#c9ced8', ink: '#181b21', muted: '#565e6c',
      accent: '#2b57a7', accentInk: '#ffffff', bad: '#b3261e', ok: '#1b6b3a', pending: '#8a5f00', focus: '#181b21',
      hole: '#d3d8e0', peg: '#2b57a7', mark: '#2b57a7', extra: '#2d88a3', arms: armsLight,
    },
  },
  table: {
    id: 'table',
    fonts: { ui: `'Alegreya Sans'${SANS}`, name: `'Rokkitt'${SERIF}` },
    radius: 10,
    drawings: { hitPoints: 'pegs', mark: 'token', slot: 'dot', head: 'mark' },
    dark: {
      background: '#10292b', card: '#17383a', raise: '#1f4749', line: '#2f5b5c', ink: '#edf1e6', muted: '#a3bdb5',
      accent: '#d8a441', accentInk: '#1c1606', bad: '#ee8a74', ok: '#86c28b', pending: '#e0b85a', focus: '#f2d48f',
      hole: '#0b1e20', peg: '#d8a441', mark: '#d8a441', extra: '#cfe3e8', arms: armsDark,
    },
    light: {
      background: '#cfdcd6', card: '#e6eee9', raise: '#f6faf7', line: '#a9c0b7', ink: '#14302f', muted: '#3f5e58',
      accent: '#8a5a0c', accentInk: '#ffffff', bad: '#a83a24', ok: '#27693a', pending: '#7d5600', focus: '#14302f',
      hole: '#b4c7bf', peg: '#7a5000', mark: '#7a5000', extra: '#2f6f82', arms: armsLight,
    },
  },
  chart: {
    id: 'chart',
    fonts: { ui: `'Barlow'${SANS}`, name: `'Barlow Condensed'${SANS}` },
    radius: 0,
    drawings: { hitPoints: 'scale', mark: 'hex', slot: 'hex', head: 'mark' },
    dark: {
      background: '#0e1b2a', card: '#14253a', raise: '#1b3049', line: '#33506f', ink: '#e3ecf5', muted: '#98b0c8',
      accent: '#ff6b4a', accentInk: '#1f0700', bad: '#ff8a70', ok: '#7fd1b0', pending: '#f0b84a', focus: '#ffd9cf',
      hole: '#0a1420', peg: '#e3ecf5', mark: '#ff6b4a', extra: '#7fd1b0', arms: armsDark,
    },
    light: {
      background: '#dfe7ee', card: '#f3f7fa', raise: '#ffffff', line: '#9db3c6', ink: '#12283f', muted: '#4d6780',
      accent: '#c5371a', accentInk: '#ffffff', bad: '#b32d12', ok: '#1a6e52', pending: '#7d5600', focus: '#12283f',
      hole: '#c9d6e1', peg: '#12283f', mark: '#c5371a', extra: '#1a8a66', arms: armsLight,
    },
  },
  ember: {
    id: 'ember',
    fonts: { ui: `'Source Sans 3'${SANS}`, name: `'Spectral'${SERIF}` },
    radius: 8,
    drawings: { hitPoints: 'bar', mark: 'token', slot: 'dot', head: 'mark' },
    dark: {
      background: '#16141a', card: '#221f28', raise: '#2c2833', line: '#37323f', ink: '#ece8f0', muted: '#a49db0',
      accent: '#b94a33', accentInk: '#ffffff', bad: '#e0708a', ok: '#6bc487', pending: '#d9a93a', focus: '#ffffff',
      hole: '#37323f', peg: '#4f9d69', mark: '#e0735c', extra: '#9db8e8', arms: armsDark,
    },
    light: {
      background: '#f4f1ee', card: '#ffffff', raise: '#ebe6e0', line: '#ddd6cf', ink: '#1f1b24', muted: '#645c6c',
      accent: '#b8412a', accentInk: '#ffffff', bad: '#b0334a', ok: '#2f7a4a', pending: '#7d5600', focus: '#1f1b24',
      hole: '#e0d9d2', peg: '#2f7a4a', mark: '#b8412a', extra: '#2b5aa8', arms: armsLight,
    },
  },
};

/** The patterns a mark can draw, so a theme that adds one fails here and not in a screen. */
export type MarkPattern = Pattern;
export type MarkColour = Colour | 'white';
