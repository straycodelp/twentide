// What the program tells the DM about when its window is elsewhere.
import { describe, expect, it } from 'vitest';
import { newNotices } from '../src/notices.ts';

describe('notices', () => {
  it('tells once about each request and each device waiting', () => {
    const first = newNotices(new Set(), { requests: ['a/1'], waiting: ['dev1'] });
    expect(first.notices).toEqual(['requests', 'join']);
    const second = newNotices(first.seen, { requests: ['a/1', 'a/2'], waiting: ['dev1'] });
    expect(second.notices).toEqual(['requests']);
    expect(newNotices(second.seen, { requests: ['a/1', 'a/2'], waiting: ['dev1'] }).notices).toEqual([]);
  });

  it('tells again about a device that left and asks once more', () => {
    const asked = newNotices(new Set(), { requests: [], waiting: ['dev1'] });
    const gone = newNotices(asked.seen, { requests: [], waiting: [] });
    expect(newNotices(gone.seen, { requests: [], waiting: ['dev1'] }).notices).toEqual(['join']);
  });
});
