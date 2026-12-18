// Contrast of every theme in both modes: 4.5:1 for text, 3:1 for what is drawn.
import { describe, expect, it } from 'vitest';
import { COLOURS } from '@twentide/core';
import { contrast } from '../src/theme/contrast.ts';
import { THEME_IDS, THEMES, type Palette } from '../src/theme/themes.ts';

const modes = THEME_IDS.flatMap((id) => (['dark', 'light'] as const).map((mode) => [`${id} ${mode}`, THEMES[id][mode]] as const));

const text: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ['ink', 'background'], ['ink', 'card'], ['ink', 'raise'],
  ['muted', 'background'], ['muted', 'card'], ['muted', 'raise'],
  ['accentInk', 'accent'],
  ['bad', 'card'], ['ok', 'card'], ['pending', 'card'], ['bad', 'background'], ['ok', 'background'],
];

const drawn: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ['peg', 'hole'], ['peg', 'card'], ['peg', 'background'],
  ['mark', 'card'], ['mark', 'background'], ['extra', 'card'], ['focus', 'background'], ['focus', 'card'],
];

describe.each(modes)('%s', (_name, palette) => {
  it.each(text)('text %s on %s reads at 4.5:1', (front, back) => {
    expect(contrast(palette[front] as string, palette[back] as string)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(drawn)('%s against %s is told apart at 3:1', (front, back) => {
    expect(contrast(palette[front] as string, palette[back] as string)).toBeGreaterThanOrEqual(3);
  });

  it('every colour of a character stands out from the card, and is told from the others', () => {
    for (const name of COLOURS) expect(contrast(palette.arms[name], palette.card), name).toBeGreaterThanOrEqual(3);
    const shades = Object.values(palette.arms);
    expect(new Set(shades).size).toBe(shades.length);
  });
});
