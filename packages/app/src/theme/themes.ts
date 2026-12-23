// Themes as data: the colours of each mode, the shades of a character's ten colours, the fonts, the shapes, and
// which drawing a few parts use. A screen never asks which theme is on: it reads the variables set from this.
import type { Colour, Pattern, SecondColour } from '@twentide/core';

export const THEME_IDS = ['tide', 'heraldic', 'table', 'ember', 'harbour'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** The drawings a theme picks from, for the parts that differ in shape and not only in colour. */
export interface Drawings {
  /** Hit points: a bar or a row of pegs. */
  readonly hitPoints: 'bar' | 'pegs'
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
  /** The border of what is written in or picked from: it is all that says where the field is. */
  readonly edge: string
  readonly ink: string
  readonly muted: string
  readonly accent: string
  readonly accentInk: string
  readonly bad: string
  readonly ok: string
  /** Text on a surface filled with `bad` or `ok`. */
  readonly signalInk: string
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
  tide: {
    id: 'tide',
    fonts: { ui: `'Barlow'${SANS}`, name: `'Barlow Condensed'${SANS}` },
    radius: 8,
    drawings: { hitPoints: 'bar', mark: 'hex', slot: 'hex', head: 'banner' },
    dark: {
      background: '#0f1930', card: '#17243f', raise: '#203152', line: '#35496f', edge: '#697c9c', ink: '#eaf2f5', muted: '#a7b8d1',
      accent: '#ff6b4a', accentInk: '#1f0700', bad: '#ff8fa6', ok: '#74cf9f', signalInk: '#1f0700', pending: '#f0b84a', focus: '#ffffff',
      hole: '#0a1224', peg: '#8fb0d9', mark: '#ff7f61', extra: '#8fd3e8', arms: armsDark,
    },
    light: {
      background: '#e3e9f1', card: '#ffffff', raise: '#f1f5f9', line: '#c2cedd', edge: '#75849c', ink: '#14213d', muted: '#4a5b78',
      accent: '#c23a1c', accentInk: '#ffffff', bad: '#a3123f', ok: '#1a6e52', signalInk: '#ffffff', pending: '#7d5600', focus: '#14213d',
      hole: '#cdd8e5', peg: '#3f5f8a', mark: '#c23a1c', extra: '#2a7a94', arms: armsLight,
    },
  },
  heraldic: {
    id: 'heraldic',
    fonts: { ui: `'Atkinson Hyperlegible Next'${SANS}`, name: `'Spectral'${SERIF}` },
    radius: 8,
    drawings: { hitPoints: 'bar', mark: 'shield', slot: 'shield', head: 'banner' },
    dark: {
      background: '#15171c', card: '#1d2027', raise: '#282c35', line: '#383d49', edge: '#707682', ink: '#f1f3f6', muted: '#a7aebb',
      accent: '#2b57a7', accentInk: '#ffffff', bad: '#ff8577', ok: '#7bcf95', signalInk: '#15171c', pending: '#e0a526', focus: '#ffffff',
      hole: '#383d49', peg: '#86aef5', mark: '#86aef5', extra: '#8fd3e8', arms: armsDark,
    },
    light: {
      background: '#e4e7ec', card: '#ffffff', raise: '#f1f3f6', line: '#c9ced8', edge: '#7c8390', ink: '#181b21', muted: '#565e6c',
      accent: '#2b57a7', accentInk: '#ffffff', bad: '#b3261e', ok: '#1b6b3a', signalInk: '#ffffff', pending: '#8a5f00', focus: '#181b21',
      hole: '#d3d8e0', peg: '#2b57a7', mark: '#2b57a7', extra: '#2d88a3', arms: armsLight,
    },
  },
  table: {
    id: 'table',
    fonts: { ui: `'Alegreya Sans'${SANS}`, name: `'Rokkitt'${SERIF}` },
    radius: 10,
    drawings: { hitPoints: 'pegs', mark: 'token', slot: 'dot', head: 'mark' },
    dark: {
      background: '#10292b', card: '#17383a', raise: '#1f4749', line: '#2f5b5c', edge: '#71938f', ink: '#edf1e6', muted: '#a3bdb5',
      accent: '#d8a441', accentInk: '#1c1606', bad: '#ee8a74', ok: '#86c28b', signalInk: '#1c1606', pending: '#e0b85a', focus: '#f2d48f',
      hole: '#0b1e20', peg: '#d8a441', mark: '#d8a441', extra: '#cfe3e8', arms: armsDark,
    },
    light: {
      background: '#cfdcd6', card: '#e6eee9', raise: '#f6faf7', line: '#a9c0b7', edge: '#637f78', ink: '#14302f', muted: '#3f5e58',
      accent: '#8a5a0c', accentInk: '#ffffff', bad: '#a83a24', ok: '#27693a', signalInk: '#ffffff', pending: '#7d5600', focus: '#14302f',
      hole: '#b4c7bf', peg: '#7a5000', mark: '#7a5000', extra: '#2f6f82', arms: armsLight,
    },
  },
  ember: {
    id: 'ember',
    fonts: { ui: `'Source Sans 3'${SANS}`, name: `'Spectral'${SERIF}` },
    radius: 8,
    drawings: { hitPoints: 'bar', mark: 'token', slot: 'dot', head: 'mark' },
    dark: {
      background: '#16141a', card: '#221f28', raise: '#2c2833', line: '#37323f', edge: '#777182', ink: '#ece8f0', muted: '#a49db0',
      accent: '#b94a33', accentInk: '#ffffff', bad: '#e0708a', ok: '#6bc487', signalInk: '#16141a', pending: '#d9a93a', focus: '#ffffff',
      hole: '#37323f', peg: '#4f9d69', mark: '#e0735c', extra: '#9db8e8', arms: armsDark,
    },
    light: {
      background: '#f4f1ee', card: '#ffffff', raise: '#ebe6e0', line: '#ddd6cf', edge: '#877f89', ink: '#1f1b24', muted: '#645c6c',
      accent: '#b8412a', accentInk: '#ffffff', bad: '#b0334a', ok: '#2f7a4a', signalInk: '#ffffff', pending: '#7d5600', focus: '#1f1b24',
      hole: '#e0d9d2', peg: '#2f7a4a', mark: '#b8412a', extra: '#2b5aa8', arms: armsLight,
    },
  },
  harbour: {
    id: 'harbour',
    fonts: { ui: `'Alegreya Sans'${SANS}`, name: `'Rokkitt'${SERIF}` },
    radius: 10,
    drawings: { hitPoints: 'bar', mark: 'hex', slot: 'hex', head: 'banner' },
    dark: {
      background: '#1f1718', card: '#2b2021', raise: '#3a2b2b', line: '#573f3c', edge: '#8c736b', ink: '#f8ede3', muted: '#cdb3a5',
      accent: '#f0794f', accentInk: '#241008', bad: '#ff8fa3', ok: '#8ccb92', signalInk: '#241008', pending: '#e9b44c', focus: '#ffe3cf',
      hole: '#171011', peg: '#e9b44c', mark: '#f48a63', extra: '#9dbbe0', arms: armsDark,
    },
    light: {
      background: '#efe1cf', card: '#fbf4ea', raise: '#fffdf8', line: '#d8c0a5', edge: '#977b69', ink: '#3a2420', muted: '#6f5145',
      accent: '#b0401f', accentInk: '#ffffff', bad: '#9e1b3c', ok: '#2f6334', signalInk: '#ffffff', pending: '#7d5600', focus: '#3a2420',
      hole: '#dfc9ae', peg: '#8f5410', mark: '#b0401f', extra: '#2f5f8f', arms: armsLight,
    },
  },
};

/** The patterns a mark can draw, so a theme that adds one fails here and not in a screen. */
export type MarkPattern = Pattern;
export type MarkColour = Colour | 'white';
