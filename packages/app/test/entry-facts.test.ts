// What a found entry says beside its text, from packs of either format.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content.ts';
import { translate } from '../src/i18n/index.ts';
import { formatDistance } from '../src/i18n/units.ts';
import { factsOf } from '../src/shared/entry-facts.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));

const lore = {
  kind: 'pack',
  format: 1,
  id: 'lore',
  version: '1.0.0',
  title: { en: 'Lore' },
  licence: 'private',
  visibility: 'players',
  languages: ['en', 'it'],
  entries: {
    'lore:spell/wither': { kind: 'spell', data: { level: 8, school: 'Necromanzia', components: 'V, S' }, text: { it: { name: 'Avvizzimento', castingTime: '1 azione', desc: 'Secca.' } } },
    'lore:species/birdfolk': { kind: 'species', data: { speed: '9 metri, volo 9 metri' }, text: { it: { name: 'Uccelli', 'traits.1.name': 'Artigli', 'traits.1.desc': 'Graffiano.' } } },
    'lore:rule/check': { kind: 'rule', data: { see: ['lore:rule/bonus', 'lore:rule/gone'] }, text: { it: { name: 'Prova' } } },
    'lore:rule/bonus': { kind: 'rule', data: {}, text: { it: { name: 'Bonus' } } },
  },
};

const content = loadContent([srd, lore]);
const say = { t: translate('en'), locale: 'en' as const, unit: 'ft' as const, distance: (feet: number) => formatDistance(feet, 'ft') };
const facts = (id: string) => factsOf(content, id, say);
const valuesOf = (id: string) => Object.fromEntries(facts(id).lines.map((line) => [line.key, line.value]));

describe('the facts of an entry', () => {
  it("say a spell's level, school, casting and components", () => {
    expect(valuesOf('srd52:spell/fireball')).toMatchObject({ level: 'Level 3', school: 'Evocation', castingTime: 'Action', components: 'V, S, M (a ball of bat guano and sulfur)' });
    expect(facts('srd52:spell/fireball').parts.map((part) => part.name)).toEqual([null, 'At higher levels']);
  });

  it('keep the words of a pack that writes them out', () => {
    expect(valuesOf('lore:spell/wither')).toMatchObject({ level: 'Level 8', school: 'Necromanzia', components: 'V, S' });
    expect(valuesOf('lore:species/birdfolk')).toMatchObject({ speed: '9 metri, volo 9 metri' });
    expect(facts('lore:species/birdfolk').parts).toEqual([{ name: 'Artigli', text: 'Graffiano.' }]);
  });

  it("give a species the traits its effects name", () => {
    expect(valuesOf('srd52:species/elf')).toMatchObject({ speed: '30 ft' });
    expect(facts('srd52:species/elf').parts.map((part) => part.name)).toContain('Trance');
  });

  it('say what a weapon does and costs', () => {
    expect(valuesOf('srd52:item/longsword')).toMatchObject({ cost: '15 gp', damage: '1d8 slashing, 1d10 slashing with two hands', weight: '3 lb' });
    expect(factsOf(content, 'srd52:item/longsword', { ...say, unit: 'm' }).lines.find((line) => line.key === 'weight')?.value).toBe('1.5 kg');
  });

  it('point a rule to those it names that a pack still has', () => {
    expect(facts('lore:rule/check').see).toEqual(['lore:rule/bonus']);
  });
});
