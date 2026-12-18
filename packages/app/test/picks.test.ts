import { describe, expect, it } from 'vitest';
import { togglePick, withoutAt } from '../src/shared/choices/picks.ts';

describe('picking the options of a choice', () => {
  it('replaces the pick when one is to be taken', () => {
    expect(togglePick(['a'], 'b', 1)).toEqual(['b']);
  });

  it('adds up to the number to take and no further', () => {
    expect(togglePick(['a'], 'b', 2)).toEqual(['a', 'b']);
    expect(togglePick(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
  });

  it('takes a pick back', () => {
    expect(togglePick(['a', 'b'], 'a', 2)).toEqual(['b']);
    expect(togglePick(['a'], 'a', 1)).toEqual([]);
  });

  it('takes one entry out of a stored list, and gives null for the last', () => {
    expect(withoutAt([['str'], ['dex', 'con']], 0)).toEqual([['dex', 'con']]);
    expect(withoutAt(['feat'], 0)).toBeNull();
  });
});
