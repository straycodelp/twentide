import { expect, it } from 'vitest';
import { buildOf } from '../src/player/updates.ts';

it('reads the build a page names', () => {
  expect(buildOf('<head><meta name="build" content="0123abcd"></head>')).toBe('0123abcd');
  expect(buildOf('<head><title>Twentide</title></head>')).toBeNull();
});
