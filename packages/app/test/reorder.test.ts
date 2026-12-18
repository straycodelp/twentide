import { describe, expect, it } from 'vitest';
import { beforeOf, dragLayout, moveTo } from '../src/ui/reorder.ts';

// Three rows of different heights, stacked.
const ROWS = [{ top: 0, height: 40 }, { top: 40, height: 60 }, { top: 100, height: 40 }];

describe('dragLayout', () => {
  it('closes the hole as soon as the row is lifted, keeping the gap where it started', () => {
    const layout = dragLayout(ROWS, 0, 0);
    expect(layout.gap).toBe(0);
    expect(layout.landing).toBe(0);
    expect(layout.shifts[1]).toBeCloseTo(-40 + 8);
    expect(layout.settled).toEqual([0, 0, 0]);
  });

  it('closes the hole and nudges the rows beside the gap, less the further out', () => {
    const layout = dragLayout(ROWS, 0, 60);
    expect(layout.gap).toBe(1);
    expect(layout.shifts[1]).toBeCloseTo(-40 - 8);
    expect(layout.shifts[2]).toBeCloseTo(-40 + 8);
  });

  it('lands the lifted row at the end', () => {
    const layout = dragLayout(ROWS, 0, 500);
    expect(layout.gap).toBe(2);
    expect(layout.landing).toBe(100);
    expect(layout.settled).toEqual([100, -40, -40]);
  });

  it('lands a row moved up, pushing the others down by its height', () => {
    const layout = dragLayout(ROWS, 2, -500);
    expect(layout.gap).toBe(0);
    expect(layout.landing).toBe(-100);
    expect(layout.settled).toEqual([40, 40, -100]);
  });
});

describe('moveTo', () => {
  it('returns a new order with the item at the index', () => {
    const ids = ['a', 'b', 'c'];
    expect(moveTo(ids, 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveTo(ids, 'c', -1)).toEqual(['c', 'a', 'b']);
    expect(ids).toEqual(['a', 'b', 'c']);
  });
});

describe('beforeOf', () => {
  it('names the item that follows, or null at the end', () => {
    expect(beforeOf(['b', 'a', 'c'], 'a')).toBe('c');
    expect(beforeOf(['b', 'c', 'a'], 'a')).toBeNull();
  });
});
