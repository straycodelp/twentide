import { describe, expect, it } from 'vitest';
import { typedNumber } from '../src/dm/AddMonster.tsx';
import { amountOf } from '../src/dm/damage-amounts.ts';

describe('typedNumber', () => {
  it('is null when empty, undefined when not a whole number in range', () => {
    expect(typedNumber('', 0, 10)).toBeNull();
    expect(typedNumber('7', 0, 10)).toBe(7);
    expect(typedNumber('11', 0, 10)).toBeUndefined();
    expect(typedNumber('2.5', 0, 10)).toBeUndefined();
    expect(typedNumber('x', 0, 10)).toBeUndefined();
  });
});

describe('amountOf', () => {
  it('takes whole amounts from 0 up, and nothing else', () => {
    expect(amountOf('0')).toBe(0);
    expect(amountOf('12')).toBe(12);
    expect(amountOf('')).toBeNull();
    expect(amountOf('-1')).toBeNull();
    expect(amountOf('1.5')).toBeNull();
  });
});
