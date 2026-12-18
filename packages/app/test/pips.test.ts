import { describe, expect, it } from 'vitest';
import { pipClick } from '../src/shared/pips.ts';

// Four slots in a row: the ones left come first, the spent ones after them.
describe('a click on one pip', () => {
  it('spends the clicked one and all after it', () => {
    expect(pipClick(3, 4, 0)).toBe(1);
    expect(pipClick(1, 4, 0)).toBe(3);
    expect(pipClick(0, 4, 1)).toBe(3);
  });

  it('gives back the clicked one and all before it', () => {
    expect(pipClick(3, 4, 1)).toBe(-1);
    expect(pipClick(3, 4, 3)).toBe(-3);
    expect(pipClick(1, 4, 3)).toBe(-1);
  });

  it('gives back the excess too when more are spent than there are', () => {
    expect(pipClick(0, 2, 3)).toBe(-2);
  });
});
