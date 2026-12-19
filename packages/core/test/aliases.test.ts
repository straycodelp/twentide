// Aliases: an id never stops working. A pack retires one of its own ids by pointing
// it to its replacement; saved data keeps the id it recorded and is resolved when read.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine, indexIds, PackError, parsePack, type RulesCharacter } from '../src/index.ts';

const base = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'pack',
  format: 1,
  id: 'homebrew',
  version: '1.0.0',
  title: { en: 'Private' },
  licence: 'private',
  visibility: 'players',
  languages: ['en', 'it'],
  entries: {
    'homebrew:item/singing-lantern': { kind: 'item', text: { it: { name: 'Lanterna canterina' } }, data: {} },
    'homebrew:spell/ember-veil': { kind: 'spell', text: { it: { name: 'Velo di brace' } }, data: {} },
  },
  ...over,
});

describe('aliases in a pack file', () => {
  it('a pack retires its own id in favour of one of its entries', () => {
    const pack = parsePack(base({ aliases: { 'homebrew:item/old-singing-lantern': 'homebrew:item/singing-lantern' } }));
    expect(pack.aliases).toEqual({ 'homebrew:item/old-singing-lantern': 'homebrew:item/singing-lantern' });
  });

  it('or in favour of an entry of another pack, which is checked when the packs are loaded together', () => {
    expect(() => parsePack(base({ aliases: { 'homebrew:spell/old-jump': 'srd52:spell/jump' } }))).not.toThrow();
  });

  it('refuses aliases that would make an id ambiguous or let one pack take over another', () => {
    const bad: [string, Record<string, string>][] = [
      ['an id of another pack', { 'srd52:spell/fireball': 'homebrew:spell/ember-veil' }],
      ['an id that is still an entry', { 'homebrew:spell/ember-veil': 'homebrew:item/singing-lantern' }],
      ['a change of kind', { 'homebrew:spell/old-ember-veil': 'homebrew:item/singing-lantern' }],
      ['a target in the pack that is not an entry', { 'homebrew:spell/old-ember-veil': 'homebrew:spell/ghost' }],
      ['a chain inside the pack', { 'homebrew:spell/a': 'homebrew:spell/b', 'homebrew:spell/b': 'homebrew:spell/ember-veil' }],
      ['itself', { 'homebrew:spell/a': 'homebrew:spell/a' }],
    ];
    for (const [name, aliases] of bad) expect(() => parsePack(base({ aliases })), name).toThrow(PackError);
  });
});

describe('indexIds resolves ids across loaded packs', () => {
  const srd = parsePack({
    ...base({ id: 'srd52', licence: 'CC-BY-4.0' }),
    entries: { 'srd52:spell/jump': { kind: 'spell', text: {}, data: {} } },
  });
  const homebrew = parsePack(
    base({
      aliases: {
        'homebrew:item/old-singing-lantern': 'homebrew:item/singing-lantern',
        'homebrew:spell/old-jump': 'srd52:spell/jump',
      },
    }),
  );

  it('a live id is itself, a retired one its replacement, an unknown one nothing', () => {
    const ids = indexIds([srd, homebrew]);
    expect(ids.resolve('homebrew:spell/ember-veil')).toBe('homebrew:spell/ember-veil');
    expect(ids.resolve('homebrew:item/old-singing-lantern')).toBe('homebrew:item/singing-lantern');
    expect(ids.resolve('homebrew:spell/old-jump')).toBe('srd52:spell/jump');
    expect(ids.resolve('homebrew:spell/nothing')).toBeNull();
  });

  it('an alias to a pack that is not loaded resolves to nothing', () => {
    expect(indexIds([homebrew]).resolve('homebrew:spell/old-jump')).toBeNull();
  });

  it('follows aliases across packs, and stops on a cycle', () => {
    const a = parsePack({ ...base({ id: 'packa', aliases: { 'packa:spell/x': 'packb:spell/x' } }), entries: {} });
    const b = parsePack({ ...base({ id: 'packb', aliases: { 'packb:spell/x': 'packa:spell/x' } }), entries: {} });
    expect(indexIds([a, b]).resolve('packa:spell/x')).toBeNull();
    const c = parsePack({ ...base({ id: 'packb', aliases: { 'packb:spell/x': 'srd52:spell/jump' } }), entries: {} });
    expect(indexIds([a, c, srd]).resolve('packa:spell/x')).toBe('srd52:spell/jump');
  });

  it('refuses two loaded packs with the same id', () => {
    expect(() => indexIds([homebrew, homebrew])).toThrow(PackError);
  });
});

const wizard = (cls: string, species: string): RulesCharacter => ({
  id: 'c',
  species,
  background: null,
  abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  classes: [{ class: cls, subclass: null, levels: 5, hpRolls: [6, 4, 4, 4, 4] }],
});

describe('a pack of our own entries loads beside the SRD', () => {
  const srdPack: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.11.twentide.json', import.meta.url), 'utf8'));
  // No `engine` field: text and data of our own, in kinds and shapes the engine does not know.
  const ours = {
    ...base({ requires: [{ id: 'srd52', version: '5.2.1' }], languages: ['it'] }),
    entries: {
      'homebrew:rule/grappling-strike': { kind: 'rule', text: { it: { name: 'Colpo di lotta' } }, data: { topic: 'combat' } },
      'homebrew:feat/moss-step': { kind: 'feat', text: { it: { name: 'Passo di muschio' } }, data: { note: 'level 4' } },
    },
    aliases: { 'homebrew:spell/old-jump': 'srd52:spell/jump' },
  };

  it('loads beside the SRD pack and every id of both is live', () => {
    const packs = srdEngine.loadPacks([srdPack, ours]);
    expect(packs.ids.has('homebrew:rule/grappling-strike')).toBe(true);
    expect(packs.ids.has('homebrew:feat/moss-step')).toBe(true);
    expect(packs.ids.has('srd52:spell/jump')).toBe(true);
    expect(packs.ids.size).toBe(1769 + 2);
    expect(packs.resolve('homebrew:spell/old-jump')).toBe('srd52:spell/jump');
  });

  it('derives a character with a text-only entry without calling it unknown', () => {
    const packs = srdEngine.loadPacks([srdPack, ours]);
    const character: RulesCharacter = { ...wizard('srd52:class/wizard', 'srd52:species/elf'), background: 'homebrew:feat/moss-step' };
    expect(srdEngine.derive(character, packs).warnings.map((w) => w.code)).not.toContain('unknownEntry');
  });

  it('the SRD alone is unchanged by loading a pack of ours', () => {
    expect(srdEngine.loadPacks([srdPack]).ids.size).toBe(1769);
  });
});

describe('the rules engine reads retired ids', () => {
  const srdPack: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.11.twentide.json', import.meta.url), 'utf8'));
  const retiring = {
    ...base({ aliases: { 'homebrew:class/old-wizard': 'srd52:class/wizard', 'homebrew:species/old-human': 'srd52:species/human' } }),
    entries: {},
  };

  it('a character saved with retired ids derives the same sheet as with the current ones', () => {
    const packs = srdEngine.loadPacks([srdPack, retiring]);
    expect(packs.resolve('homebrew:class/old-wizard')).toBe('srd52:class/wizard');
    const current = srdEngine.derive(wizard('srd52:class/wizard', 'srd52:species/human'), packs);
    const retired = srdEngine.derive(wizard('homebrew:class/old-wizard', 'homebrew:species/old-human'), packs);
    expect(retired).toEqual(current);
  });

  it('an id that resolves to nothing is missing from the sheet, which says so', () => {
    const packs = srdEngine.loadPacks([srdPack]);
    expect(srdEngine.derive(wizard('homebrew:class/old-wizard', 'srd52:species/human'), packs).warnings).toContainEqual({ code: 'unknownEntry', params: { id: 'homebrew:class/old-wizard' } });
  });
});
