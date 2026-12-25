// A monster's stat block, drawn from packs of either format.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadContent } from '../src/content.ts';
import { I18nProvider, translate, type Locale } from '../src/i18n/index.ts';
import { formatDistance } from '../src/i18n/units.ts';
import { ContentContext } from '../src/shared/content-context.ts';
import { StatBlock } from '../src/shared/StatBlock.tsx';
import { statBlockOf } from '../src/shared/stat-block.ts';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));

const lore = {
  kind: 'pack',
  format: 1,
  id: 'lore',
  version: '1.0.0',
  title: { en: 'Lore' },
  licence: 'private',
  visibility: 'players',
  languages: ['en'],
  entries: {
    'lore:monster/gust': {
      kind: 'monster',
      data: { ac: 16, hp: 66, hpDice: '12d8 + 12', init: 3, speed: '30 ft., fly 50 ft.', abilities: [10, 16, 12, 13, 17, 12], saves: [0, 3, 1, 1, 5, 1], skills: 'Arcana +3', senses: 'passive Perception 17', immunities: '', cr: '4', xp: 1100, pb: 2, size: 'Medium', type: 'Elemental', legendaryUses: '3 (4 in the lair)' },
      text: { en: { name: 'Gust', 'traits.1.name': 'Airy', 'traits.1.desc': 'It floats.', 'actions.2.name': 'Second', 'actions.2.desc': 'B.', 'actions.10.name': 'Tenth', 'actions.10.desc': 'C.', 'legendaryActions.1.name': 'Again', 'legendaryActions.1.desc': 'D.' } },
    },
  },
};

const content = loadContent([srd, lore]);
const monsters = content.idsOfKind('monster');
const say = (locale: Locale) => ({ t: translate(locale), locale, unit: 'ft' as const, distance: (feet: number) => formatDistance(feet, 'ft') });
const of = (id: string, locale: Locale = 'en') => statBlockOf(content, id, say(locale));

let spoken: Locale = 'en';
vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'twentide.locale' ? spoken : null), setItem: () => {} });
afterAll(() => vi.unstubAllGlobals());

const draw = (id: string, locale: Locale): string => {
  spoken = locale;
  return renderToStaticMarkup(createElement(I18nProvider, null, createElement(ContentContext.Provider, { value: content }, createElement(StatBlock, { id }))));
};

describe('stat block', () => {
  it.each(['en', 'it'] as const)('draws every monster of the SRD in %s', (locale) => {
    expect(monsters.length).toBeGreaterThan(300);
    for (const id of monsters) {
      const drawn = draw(id, locale);
      expect(drawn, id).toContain('stat-block');
      // No key left untranslated, no placeholder left unfilled, nothing missing written out.
      expect(drawn, id).not.toMatch(/(stat|creature|size|damage|ability)\.[a-z]|\{[a-z]+\}|undefined|\[object|NaN/);
    }
  });

  it('puts what to roll above an action', () => {
    const dragon = of('srd52:monster/adult-red-dragon');
    const chips = (key: string) => dragon?.sections.flatMap((s) => s.actions).find((a) => a.key === key)?.chips.map((c) => c.text);
    expect(chips('rend')).toEqual(['+14 to hit', 'reach 10 ft', '1d10+8 slashing', '2d4 fire']);
    expect(chips('fire-breath')).toEqual(['Recharge 5–6', 'DC 21 DEX', '60 ft cone', '17d6 fire', 'half on a success']);
    expect(dragon?.sections.at(-1)?.title).toBe('Legendary actions (3, 4 in the lair)');
    expect(of('srd52:monster/goblin-warrior')?.defences[0]).toMatchObject({ value: '15 (Leather Armor, Shield)' });
  });

  it('lists the spells of a casting by how often', () => {
    const casting = of('srd52:monster/mage')?.sections.flatMap((s) => s.actions).find((a) => a.key === 'spellcasting');
    expect(casting?.spells.map((l) => l.label)).toContain('2/day');
    expect(casting?.spells.find((l) => l.label === '2/day')?.value).toBe('Fireball, Invisibility');
  });

  it('keeps words a pack wrote where no damage type says them', () => {
    expect(of('srd52:monster/rakshasa')?.traits.find((l) => l.key === 'vulnerabilities')?.value).toContain('bless spell');
    expect(of('srd52:monster/zombie')?.traits.find((l) => l.key === 'immunities')?.value).toBe('poison; Exhaustion, Poisoned');
  });

  it('shows what a monster of the first format has', () => {
    const block = of('lore:monster/gust');
    expect(block?.subtitle).toBe('Medium Elemental');
    expect(block?.abilities[1]).toEqual({ ability: 'dex', score: 16, modifier: 3, save: 3 });
    expect(block?.sections.map((s) => s.actions.map((a) => a.name))).toEqual([['Airy'], ['Second', 'Tenth'], ['Again']]);
    expect(block?.sections.at(-1)?.title).toBe('Legendary actions (3 (4 in the lair))');
    expect(block?.traits.map((l) => l.key)).toEqual(['skills', 'senses', 'challenge']);
  });

  it('is nothing for what is no monster', () => {
    expect(of('srd52:spell/fireball')).toBeNull();
    expect(of('lore:monster/gone')).toBeNull();
  });
});
