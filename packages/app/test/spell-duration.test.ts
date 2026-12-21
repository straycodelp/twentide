import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content.ts';
import { readDuration } from '../src/shared/spell-duration.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.15.twentide.json', import.meta.url), 'utf8')) as {
  entries: Record<string, { kind: string, text: { en: { duration: string, desc: string }, it?: { duration: string, desc: string } } }>
};
const spells = Object.entries(srd.entries).filter(([, e]) => e.kind === 'spell');

describe('how long a spell lasts, read from its text', () => {
  it('counts a minute as ten rounds, and leaves what is timed to a rest that outlasts it', () => {
    expect(readDuration('up to 1 minute')).toEqual({ rounds: 10, at: 'start', lasts: 'shortRest' });
    expect(readDuration('concentrazione, fino a 10 minuti')).toEqual({ rounds: 100, at: 'start', lasts: 'shortRest' });
    expect(readDuration('up to 6 rounds')).toEqual({ rounds: 6, at: 'start', lasts: 'shortRest' });
  });

  it('gives hours and days no rounds', () => {
    expect(readDuration('1 hour')).toEqual({ rounds: null, at: 'start', lasts: 'shortRest' });
    expect(readDuration('Concentrazione, fino a 8 ore')).toEqual({ rounds: null, at: 'start', lasts: 'longRest' });
    expect(readDuration('24 hours')).toEqual({ rounds: null, at: 'start', lasts: 'removed' });
    expect(readDuration('up to 1 day')).toEqual({ rounds: null, at: 'start', lasts: 'removed' });
    expect(readDuration('Until dispelled')).toEqual({ rounds: null, at: 'start', lasts: 'removed' });
  });

  it('ends a round at the end of a turn when the text says so', () => {
    expect(readDuration('1 round', 'Until the start of your next turn, you have a +5 bonus.')?.at).toBe('start');
    expect(readDuration('1 round', 'The next attack before the end of your next turn has Advantage.')?.at).toBe('end');
    expect(readDuration('1 round', 'Prima del termine del turno successivo dell\'incantatore, ha vantaggio.')?.at).toBe('end');
  });

  it('reads nothing from what does not last, or lasts in more than one way', () => {
    expect(readDuration('Instantaneous')).toBeNull();
    expect(readDuration('Istantanea o 1 ora (secondo l\'effetto)')).toBeNull();
    expect(readDuration('Special')).toBeNull();
    expect(readDuration(undefined)).toBeNull();
  });

  it('reads the same from both languages of every SRD spell', () => {
    const differ = spells.flatMap(([id, { text }]) => {
      const [english, italian] = [readDuration(text.en.duration, text.en.desc), text.it ? readDuration(text.it.duration, text.it.desc) : undefined];
      return italian !== undefined && JSON.stringify(english) !== JSON.stringify(italian) ? [`${id}: ${JSON.stringify(english)} / ${JSON.stringify(italian)}`] : [];
    });
    expect(differ).toEqual([]);
    const unread = spells.flatMap(([, { text }]) => (readDuration(text.en.duration, text.en.desc) === null ? [text.en.duration] : []));
    expect([...new Set(unread)].toSorted()).toEqual(['Instantaneous', 'Special']);
  });

  it('is what the content proposes, through any language it has', () => {
    const content = loadContent([srd]);
    expect(content.duration('srd52:spell/bless')).toEqual({ rounds: 10, at: 'start', lasts: 'shortRest' });
    expect(content.duration('srd52:spell/guiding-bolt')).toMatchObject({ rounds: 1, at: 'end' });
    expect(content.duration('srd52:spell/fireball')).toBeNull();
    expect(content.duration('srd52:spell/nothing')).toBeNull();
    expect(content.spell('srd52:spell/bless')?.affects).toBe(true);
    expect(content.spell('srd52:spell/hold-person')?.affects).toBe(false);
  });
});
