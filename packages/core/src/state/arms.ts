// The colours and pattern a character is recognised by. Names, not colour values: each theme of the app gives
// a name the shade that reads well on it.

/** A character's main colour. */
export const COLOURS = ['blue', 'red', 'green', 'purple', 'orange', 'teal', 'pink', 'gold', 'brown', 'slate'] as const;
export type Colour = (typeof COLOURS)[number];

/** What the pattern is drawn in. */
export const SECOND_COLOURS = [...COLOURS, 'white'] as const;
export type SecondColour = (typeof SECOND_COLOURS)[number];

export const PATTERNS = ['chevron', 'bend', 'pale', 'quarter', 'fess', 'saltire', 'pile', 'plain'] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface Arms {
  readonly colour: Colour
  readonly second: SecondColour
  readonly pattern: Pattern
}

/** Arms for a character that joins those in `taken`: the least used colour, and a pattern not yet seen with it. */
export function freeArms(taken: readonly Arms[]): Arms {
  const uses = (colour: Colour): number => taken.filter((a) => a.colour === colour).length;
  const colour = COLOURS.reduce((best, next) => (uses(next) < uses(best) ? next : best));
  const free = PATTERNS.find((p) => !taken.some((a) => a.colour === colour && a.pattern === p));
  // The first characters differ by pattern too, for whoever does not tell their colours apart.
  const turn = PATTERNS[taken.length % PATTERNS.length] as Pattern;
  const pattern = taken.some((a) => a.colour === colour && a.pattern === turn) ? (free ?? turn) : turn;
  return { colour, second: 'white', pattern };
}
