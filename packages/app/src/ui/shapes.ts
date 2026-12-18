// The outlines a theme picks from, on a 24 by 24 field: for a character's mark and for a spell slot.
export const SHAPES = {
  token: 'M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22Z',
  dot: 'M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22Z',
  hex: 'M12 1L21.5 6.5V17.5L12 23L2.5 17.5V6.5Z',
  shield: 'M3 2H21V12C21 18 17 21 12 23C7 21 3 18 3 12Z',
} as const;
