import { describe, expect, it } from 'vitest';
import { barParts, BAND_TEXT, BAND_TONE, pegsOf } from '../src/ui/health.ts';

describe('the bar of hit points', () => {
  it('has a band at each threshold', () => {
    const bands = [20, 19, 11, 10, 1, 0].map((left) => barParts(left, 20).band);
    expect(bands).toEqual(['unhurt', 'hurt', 'hurt', 'bloodied', 'bloodied', 'down']);
  });

  it('gives each band a look of its own', () => {
    expect(new Set(Object.values(BAND_TONE)).size).toBe(4);
    expect(new Set(Object.values(BAND_TEXT)).size).toBe(4);
  });

  it('never covers hit points with temporary ones', () => {
    expect(barParts(10, 20, 5)).toEqual({ band: 'bloodied', left: 50, temp: 25 });
    expect(barParts(20, 20, 20)).toEqual({ band: 'unhurt', left: 50, temp: 50 });
  });

  it('is empty with no maximum', () => {
    expect(barParts(0, 0)).toEqual({ band: 'down', left: 0, temp: 0 });
  });

  it('lights a peg for the last point, and puts one out for the first lost', () => {
    expect(pegsOf(barParts(1, 143), 20)).toEqual({ left: 1, temp: 0 });
    expect(pegsOf(barParts(42, 43), 20)).toEqual({ left: 19, temp: 0 });
    expect(pegsOf(barParts(43, 43), 20)).toEqual({ left: 20, temp: 0 });
    expect(pegsOf(barParts(0, 43), 20)).toEqual({ left: 0, temp: 0 });
  });
});
