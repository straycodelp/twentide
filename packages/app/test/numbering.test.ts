import { describe, expect, it } from 'vitest';
import { numberedNames } from '../src/dm/numbering.ts';

describe('numberedNames', () => {
  it('keeps the plain name of a lone monster with no namesake', () => {
    expect(numberedNames('Goblin', 1, ['Vex'])).toEqual(['Goblin']);
  });

  it('numbers several copies from 1', () => {
    expect(numberedNames('Goblin', 3, [])).toEqual(['Goblin 1', 'Goblin 2', 'Goblin 3']);
  });

  it('continues after the highest number in the fight', () => {
    expect(numberedNames('Goblin', 2, ['Goblin 1', 'Goblin 4', 'Goblin Boss'])).toEqual(['Goblin 5', 'Goblin 6']);
  });

  it('counts a plain namesake as the first', () => {
    expect(numberedNames('Goblin', 1, ['Goblin'])).toEqual(['Goblin 2']);
  });

  it('takes a name with punctuation literally', () => {
    expect(numberedNames('Orc (war)', 2, ['Orc (war) 3', 'Orc xwar) 9'])).toEqual(['Orc (war) 4', 'Orc (war) 5']);
  });
});
