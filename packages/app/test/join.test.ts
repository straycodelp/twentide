import { describe, expect, it } from 'vitest';
import { canonicalBytes, toBase64Url } from '@twentide/core';
import { parseHash } from '../src/player/join.ts';

const payload = { v: 1, table: 'AAAA', secret: 'BBBB', campaign: { id: `cmp_${'a'.repeat(26)}`, name: 'Keep' } };
const hash = (value: unknown): string => `#j=${toBase64Url(canonicalBytes(value))}`;

describe('invitation in the address', () => {
  it('reads the payload of the QR', () => {
    expect(parseHash(hash(payload))).toEqual({ kind: 'ok', invitation: payload });
  });

  it('tells apart no invitation and a broken one', () => {
    expect(parseHash('')).toEqual({ kind: 'none' });
    expect(parseHash('#other')).toEqual({ kind: 'none' });
    expect(parseHash('#j=!!!')).toEqual({ kind: 'bad' });
    expect(parseHash(hash({ ...payload, v: 2 }))).toEqual({ kind: 'bad' });
    expect(parseHash(hash({ ...payload, campaign: { id: '__proto__', name: 'x' } }))).toEqual({ kind: 'bad' });
  });
});
