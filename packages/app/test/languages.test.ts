// A pack in a language the app does not speak is read and found all the same.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inLanguage, loadContent } from '../src/content.ts';
import { indexOf } from '../src/shared/search.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as unknown;
const cosas = {
  kind: 'pack', format: 2, id: 'cosas', version: '1.0.0', title: { es: 'Cosas' }, licence: 'private', visibility: 'players', languages: ['es', 'en'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'cosas:feat/ojo': { kind: 'feat', text: { es: { name: 'Ojo Ágil', desc: 'Ves lejos.' } }, data: { category: 'general' } },
    'cosas:feat/pie': { kind: 'feat', text: { en: { name: 'Quick Foot' }, es: { name: 'Pie Veloz', desc: 'Corres.' } }, data: { category: 'general' } },
  },
};
const content = loadContent([srd, cosas]);

describe('a text in other languages', () => {
  it('is the reader’s, else English, else the first there is', () => {
    const read = (text: string): string => text;
    expect(inLanguage({ it: 'a', en: 'b', es: 'c' }, 'it', read)).toBe('a');
    expect(inLanguage({ en: 'b', es: 'c' }, 'it', read)).toBe('b');
    expect(inLanguage({ fr: 'd', es: 'c' }, 'it', read)).toBe('c');
    expect(inLanguage({}, 'it', read)).toBeUndefined();
  });

  it('names and describes an entry, each part from the language that has it', () => {
    expect(content.nameOf('cosas:feat/ojo', 'it')).toBe('Ojo Ágil');
    expect(content.nameOf('cosas:feat/pie', 'it')).toBe('Quick Foot');
    expect(content.descOf('cosas:feat/pie', 'it')).toBe('Corres.');
  });

  it('is found by the name in any language', () => {
    const names = indexOf(content, 'it').find((e) => e.id === 'cosas:feat/pie')?.names;
    expect(names).toEqual(expect.arrayContaining(['quick foot', 'pie veloz']));
  });
});
