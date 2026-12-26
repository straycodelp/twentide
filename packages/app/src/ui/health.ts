// How hit points look, the same on every screen: green unhurt, yellow hurt, red Bloodied, black at 0.
import { bandOf, type Band, type Life } from '@twentide/core';
import type { Tone } from './kit.tsx';

export const BAND_TONE = { unhurt: 'success', hurt: 'pending', bloodied: 'error', down: 'down' } as const satisfies Record<Band, Tone>;
export const LIFE_TONE = { dying: 'down', stable: 'success', dead: 'down' } as const satisfies Record<Life, Tone>;

/** A number or a word in the colour of its band. */
export const BAND_TEXT: Readonly<Record<Band, string>> = {
  unhurt: 'text-success',
  hurt: 'text-pending',
  bloodied: 'text-error',
  down: 'text-foreground',
};

export interface BarParts {
  readonly band: Band
  /** Percentages of the whole bar, which grows to hold the temporary points beyond the maximum. */
  readonly left: number
  readonly temp: number
}

export function barParts(value: number, max: number, temp = 0): BarParts {
  const left = Math.min(Math.max(0, value), Math.max(0, max));
  const extra = Math.max(0, temp);
  const whole = Math.max(max, left + extra, 1);
  return { band: bandOf(value, max), left: (left / whole) * 100, temp: (extra / whole) * 100 };
}

export interface Pegs {
  readonly left: number
  readonly temp: number
}

/** The bar as pegs: one stays lit while any of its share is left, and one goes out as soon as a point is lost. */
export function pegsOf({ band, left, temp }: BarParts, pegs: number): Pegs {
  const extra = Math.min(pegs - 1, Math.ceil((temp / 100) * pegs));
  const lit = Math.min(pegs - extra, Math.ceil((left / 100) * pegs));
  const lost = band !== 'unhurt' && left + temp < 100;
  return { left: lost && lit + extra === pegs ? lit - 1 : lit, temp: extra };
}
