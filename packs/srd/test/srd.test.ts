// The SRD pack: built from the pinned engine's data, nothing lost, ids that never change.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packBytes, PackError, packHash, parseContentPack } from '@twentide/core/packs';
import { ACTION_ENTRIES } from '../src/actions.ts';
import { convertSrd, type SrdSource } from '../src/convert.ts';
import { loadSource, PACK_FILE, SNAPSHOT_FILE } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';
import { publishedNames } from '../src/published.ts';

const source = loadSource();
const built = convertSrd(source, SRD_OPTIONS);
const committedText = readFileSync(PACK_FILE, 'utf8');
const committed = parseContentPack(JSON.parse(committedText));
/** The source has one weapon for all the bonuses, and none of the actions anyone takes: those entries are ours. */
const isBonus = (id: string): boolean => /^srd52:item\/.+-[123]$/.test(id) && committed.entries[id]?.data?.['copyOf'] !== undefined;
const isOurs = (id: string): boolean => isBonus(id) || id in ACTION_ENTRIES;

describe('the committed pack', () => {
  it('is exactly what the build makes from the pinned data (rerun `npm run build -w @twentide/srd` if not)', () => {
    expect(committedText).toBe(new TextDecoder().decode(packBytes(built)));
  });

  it('is canonical JSON, a pack of this format, with a stable hash', () => {
    expect(committedText).toBe(new TextDecoder().decode(packBytes(committed)));
    expect(packHash(committed)).toBe(packHash(built));
    expect(packHash(committed)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('carries the attribution CC BY 4.0 asks for', () => {
    expect(committed).toMatchObject({ id: 'srd52', version: '5.2.1-twentide.17', licence: 'CC-BY-4.0', languages: ['en', 'it'] });
    // The statement is on the first page of the official PDF.
    expect(committed.attribution).toContain('This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.');
    expect(committed.attribution).toContain('The material was modified');
  });
});

describe('a counter beside a spell its entry gives', () => {
  type Shape = { readonly type: string, readonly spell?: string, readonly free?: boolean, readonly atWill?: boolean, readonly casts?: readonly string[] };
  const paired = Object.entries(committed.entries).flatMap(([id, entry]) => {
    const effects = (entry.effects ?? []) as readonly Shape[];
    const given = effects.filter((e) => e.type === 'grantSpell' && e.free !== true && e.atWill !== true).map((e) => e.spell);
    const counters = effects.filter((e) => e.type === 'uses');
    return given.length > 0 && counters.length > 0 ? [[id, counters.map((c) => c.casts)] as const] : [];
  });

  it('casts it without a slot, as each text says', () => {
    expect(Object.fromEntries(paired)).toEqual({
      'srd52:feature/draconic-sorcery-dragon-companion': [['srd52:spell/summon-dragon']],
      'srd52:feature/paladin-faithful-steed': [['srd52:spell/find-steed']],
      'srd52:feature/paladin-paladins-smite': [['srd52:spell/divine-smite']],
      'srd52:feature/ranger-favored-enemy': Array.from({ length: 5 }, () => ['srd52:spell/hunters-mark']),
      'srd52:feature/warlock-contact-patron': [['srd52:spell/contact-other-plane']],
      'srd52:trait/gnomish-lineage-forest-gnome': [['srd52:spell/speak-with-animals']],
    });
  });
});

describe('a spell of several attacks', () => {
  const WORDS = ['zero', 'one', 'two', 'three', 'four'];
  const spells = Object.entries(committed.entries).filter(([, entry]) => entry.kind === 'spell');
  const textOf = (id: string): string => `${committed.entries[id]?.text['en']?.['desc']} ${committed.entries[id]?.text['en']?.['higherLevel']}`;

  it('is every one whose text asks for a roll for each beam or ray', () => {
    const asks = spells.filter(([id]) => /attack( roll)? for each/.test(textOf(id))).map(([id]) => id);
    const counted = spells.filter(([, { data }]) => data?.['attacksAtSlotLevel'] !== undefined || data?.['attacksAtCharacterLevel'] !== undefined).map(([id]) => id);
    expect(asks.toSorted()).toEqual(['srd52:spell/eldritch-blast', 'srd52:spell/scorching-ray']);
    expect(counted.toSorted()).toEqual(asks.toSorted());
  });

  it('has as many as the text says', () => {
    const beams = [...textOf('srd52:spell/eldritch-blast').matchAll(/(\w+) beams at level (\d+)/g)].map(([, n, level]) => [level, WORDS.indexOf(n ?? '')]);
    expect(committed.entries['srd52:spell/eldritch-blast']?.data?.['attacksAtCharacterLevel']).toEqual({ 1: 1, ...Object.fromEntries(beams) });
    expect(beams).toHaveLength(3);
    const text = textOf('srd52:spell/scorching-ray');
    const first = WORDS.indexOf(/hurl (\w+) fiery rays/.exec(text)?.[1] ?? '');
    const from = Number(/one additional ray for each spell slot level above (\d)/.exec(text)?.[1]);
    expect(committed.entries['srd52:spell/scorching-ray']?.data?.['attacksAtSlotLevel']).toEqual(Object.fromEntries(Array.from({ length: 10 - from }, (_, i) => [from + i, first + i])));
  });
});

describe('nothing is lost from the source', () => {
  const sourceEntries = Object.values(source.files).flatMap((file) => file.entries);

  it('has every entry once', () => {
    const ids = Object.keys(committed.entries);
    expect(ids.filter((id) => !isOurs(id)).toSorted()).toEqual(sourceEntries.map((e) => e.id).toSorted());
    expect(sourceEntries.length).toBe(1769);
    expect(ids.filter(isBonus)).toHaveLength(38 * 3);
    expect(Object.keys(ACTION_ENTRIES).filter((id) => ids.includes(id))).toHaveLength(5);
  });

  it('keeps every text key of both languages, each in exactly one entry', () => {
    for (const lang of ['en', 'it'] as const) {
      const inSource = Object.values(source.texts[lang]).reduce((n, file) => n + Object.keys(file).length, 0);
      const inPack = Object.entries(committed.entries).reduce((n, [id, e]) => n + (isOurs(id) ? 0 : Object.keys(e.text[lang] ?? {}).length), 0);
      expect(inPack, lang).toBe(inSource);
      // Counted in the vendored locales at the pinned commit; Italian lacks four keys English has.
      expect(inSource, lang).toBe(lang === 'en' ? 8023 : 8019);
    }
  });

  it('has the name of every entry in English, and in Italian too', () => {
    for (const [id, entry] of Object.entries(committed.entries)) {
      expect(entry.text.en?.['name'], id).toBeTypeOf('string');
      expect(entry.text.it?.['name'], id).toBeTypeOf('string');
    }
  });

  it('keeps the texts as they are', () => {
    expect(committed.entries['srd52:spell/acid-arrow']?.text.it?.['name']).toBe('Freccia acida');
    expect(committed.entries['srd52:class/wizard']?.text.en?.['spellcasting.1.name']).toBeTypeOf('string');
  });

  it('gives every monster its initiative, and the 32 with legendary actions their uses', () => {
    const monsters = Object.entries(committed.entries).filter(([, e]) => e.kind === 'monster');
    for (const [id, entry] of monsters) {
      const data = entry.data as { initiative?: { bonus: number; score: number }; legendaryUses?: unknown; legendary?: unknown };
      expect(data.initiative, id).toBeDefined();
      expect(data.legendaryUses !== undefined, id).toBe(data.legendary !== undefined);
    }
    expect(monsters.filter(([, e]) => (e.data as { legendaryUses?: unknown }).legendaryUses !== undefined)).toHaveLength(32);
  });

  it("keeps what the PDF prints, even where its initiative is not 10 plus the bonus", () => {
    const odd = Object.entries(committed.entries).flatMap(([id, e]) => {
      const initiative = (e.data as { initiative?: { bonus: number; score: number } } | undefined)?.initiative;
      return initiative && initiative.score !== 10 + initiative.bonus ? [id] : [];
    });
    expect(odd).toEqual(['srd52:monster/gray-ooze', 'srd52:monster/invisible-stalker']);
  });

  it('counts the attacks that its first sentence names, the replaceable one and a listed claw included', () => {
    const counted = (name: string): unknown => {
      const data = committed.entries[`srd52:monster/${name}`]?.data as { actions: { multiattack?: unknown }[] } | undefined;
      return (data?.actions ?? []).find((a) => a.multiattack !== undefined)?.multiattack;
    };
    expect(counted('adult-red-dragon')).toEqual([{ action: 'rend', count: 3 }]);
    expect(counted('young-brass-dragon')).toEqual([{ action: 'rend', count: 3 }]);
    expect(counted('chimera')).toEqual([{ action: 'ram', count: 1 }, { action: 'bite', count: 1 }, { action: 'claw', count: 1 }]);
    expect(counted('behir')).toEqual([{ action: 'bite', count: 1 }, { action: 'constrict', count: 1 }]);
  });

  it('makes monsters DM-only and nothing else', () => {
    for (const [id, entry] of Object.entries(committed.entries)) {
      expect(entry.visibility, id).toBe(entry.kind === 'monster' ? 'dm' : undefined);
    }
  });
});

describe('published names never change', () => {
  const snapshot = readFileSync(SNAPSHOT_FILE, 'utf8').trim().split('\n');
  const names = publishedNames(committed);
  const kept = new Set([...names, ...Object.keys(committed.aliases ?? {})]);

  it('the snapshot is sorted and has no duplicates', () => {
    expect(snapshot).toEqual(snapshot.toSorted());
    expect(new Set(snapshot).size).toBe(snapshot.length);
  });

  it('no published name has stopped working: an id is still an entry or an alias, an action keeps its key', () => {
    expect(snapshot.filter((name) => !kept.has(name))).toEqual([]);
  });

  it('every name is in the snapshot (add new ones with `npm run ids:update -w @twentide/srd`)', () => {
    const published = new Set(snapshot);
    expect(names.filter((name) => !published.has(name))).toEqual([]);
  });
});

const entry = (id: string, kind = 'spell') => ({ id, kind, effects: [], data: {} });

describe('convertSrd refuses a source it cannot convert whole', () => {
  const manifest = { id: 'srd52', ruleset: 'srd52', version: 'x', license: 'CC-BY-4.0', attribution: 'a' };
  const ok = (): SrdSource => ({
    files: { spells: { manifest, entries: [entry('srd52:spell/a-b')] } },
    texts: { en: { spells: { 'a-b.name': 'A B' } }, it: { spells: { 'a-b.name': 'A B' } } },
  });

  it('accepts the small source', () => {
    expect(convertSrd(ok(), SRD_OPTIONS).entries['srd52:spell/a-b']?.text.en).toEqual({ name: 'A B' });
  });

  it('refuses a text key no entry owns', () => {
    const s = ok();
    s.texts.en['spells'] = { 'a-b.name': 'A B', 'ghost.name': 'Ghost' };
    expect(() => convertSrd(s, SRD_OPTIONS)).toThrow(/ghost\.name/);
  });

  it('refuses files that disagree about the pack', () => {
    const s = ok();
    s.files['items'] = { manifest: { ...manifest, license: 'other' }, entries: [entry('srd52:item/x', 'item')] };
    s.texts.en['items'] = {};
    s.texts.it['items'] = {};
    expect(() => convertSrd(s, SRD_OPTIONS)).toThrow(/manifest/);
  });

  it('refuses an id that appears twice', () => {
    const s = ok();
    s.files['more'] = { manifest, entries: [entry('srd52:spell/a-b')] };
    s.texts.en['more'] = {};
    s.texts.it['more'] = {};
    expect(() => convertSrd(s, SRD_OPTIONS)).toThrow(/twice/);
  });

  it('refuses an entry the pack format would not accept', () => {
    const s = ok();
    s.files['spells'] = { manifest, entries: [entry('srd52:spell/Bad Slug')] };
    s.texts.en['spells'] = {};
    s.texts.it['spells'] = {};
    expect(() => convertSrd(s, SRD_OPTIONS)).toThrow(PackError);
  });
});
