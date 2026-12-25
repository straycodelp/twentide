import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conditionSign, LIFE_SIGNS, SPELL_SIGN, UNKNOWN_SIGN } from '../src/shared/state-signs.ts';

const ids = readFileSync(new URL('../../../packs/srd/ids.snapshot.txt', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .filter((id) => id.startsWith('srd52:condition/'));

describe('the signs of the states', () => {
  it('has one for every condition of the SRD', () => {
    expect(ids.length).toBeGreaterThan(10);
    expect(ids.filter((id) => conditionSign(id) === UNKNOWN_SIGN)).toEqual([]);
  });

  it('tells every state apart by its shape, not by its colour', () => {
    const icons = [...ids.map(conditionSign), ...Object.values(LIFE_SIGNS), SPELL_SIGN, UNKNOWN_SIGN].map((sign) => sign.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('gives a condition of another pack a sign as well', () => {
    expect(conditionSign('mine:condition/cursed')).toBe(UNKNOWN_SIGN);
  });
});
