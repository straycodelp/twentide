// Packs: the file format, its hash, and the mapping to the engine's pack.
import { describe, expect, it } from 'vitest';
import {
  DOMAINS,
  labelled,
  PackError,
  packBytes,
  packHash,
  parsePack,
  sha256,
  toBase64Url,
  toEnginePack,
  utf8Decode,
  type PackV1,
} from '../src/index.ts';

const pack = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'pack',
  format: 1,
  id: 'demo',
  version: '1.0.0',
  title: { en: 'Demo' },
  licence: 'CC-BY-4.0',
  attribution: 'Demo attribution',
  visibility: 'players',
  languages: ['en', 'it'],
  engine: { name: 'srd-rules-engine', format: '1' },
  entries: {
    'demo:class/wizard': {
      kind: 'class',
      text: { en: { name: 'Wizard', 'spellcasting.1.name': 'Spellcasting' }, it: { name: 'Mago' } },
      data: { hitDie: 6 },
      rules: { effects: [{ type: 'trait', id: 'demo:trait/arcane' }] },
    },
    'demo:subclass/evoker': { kind: 'subclass', parent: 'demo:class/wizard', text: { en: { name: 'Evoker' } }, data: {} },
    'demo:monster/rat': { kind: 'monster', visibility: 'dm', text: { en: { name: 'Rat' } }, data: { cr: 0.125 } },
  },
  ...over,
});

describe('parsePack', () => {
  it('accepts a well-formed pack, including decimals in data', () => {
    const parsed = parsePack(pack());
    expect(parsed.entries['demo:monster/rat']?.data).toEqual({ cr: 0.125 });
  });

  it('refuses what is not a pack of this format', () => {
    const bad: [string, unknown][] = [
      ['not an object', 'pack'],
      ['another format', pack({ format: 2 })],
      ['a file that does not say what it is', pack({ kind: undefined })],
      ['a file of another kind', pack({ kind: 'export' })],
      ['an unknown field', pack({ extra: true })],
      ['an invalid id', pack({ id: 'Demo' })],
      ['a version that is not semver', pack({ version: 'latest' })],
      ['a visibility that does not exist', pack({ visibility: 'everyone' })],
      ['a language we do not have', pack({ languages: ['xx'] })],
      ['entries as a list', pack({ entries: [] })],
      ['data as a list', pack({ entries: { 'demo:spell/x': { kind: 'spell', text: {}, data: [] } } })],
    ];
    for (const [name, value] of bad) expect(() => parsePack(value), name).toThrow(PackError);
  });

  it('refuses an entry whose id does not carry the pack id and its kind', () => {
    const base = pack() as { entries: Record<string, unknown> };
    const withEntry = (id: string, entry: unknown) => pack({ entries: { ...base.entries, [id]: entry } });
    const entry = { kind: 'spell', text: { en: { name: 'X' } }, data: {} };
    expect(() => parsePack(withEntry('other:spell/x', entry))).toThrow(PackError);
    expect(() => parsePack(withEntry('demo:item/x', entry))).toThrow(PackError); // the id says item
    expect(() => parsePack(withEntry('demo:spell/Bad Slug', entry))).toThrow(PackError);
    expect(() => parsePack(withEntry('demo:spell/x', { ...entry, extra: 1 }))).toThrow(PackError);
    expect(() => parsePack(withEntry('demo:spell/x', { ...entry, text: { fr: { name: 'X' } } }))).toThrow(PackError);
  });

  it('refuses text in a language the pack does not declare', () => {
    expect(() => parsePack(pack({ languages: ['en'] }))).toThrow(PackError); // the class has Italian text
  });

  it('refuses a parent that is in the pack but does not exist', () => {
    const base = pack() as { entries: Record<string, Record<string, unknown>> };
    const entries = { ...base.entries, 'demo:subclass/evoker': { ...base.entries['demo:subclass/evoker'], parent: 'demo:class/ghost' } };
    expect(() => parsePack(pack({ entries }))).toThrow(PackError);
  });

  it('refuses values that are not JSON', () => {
    const base = pack() as { entries: Record<string, Record<string, unknown>> };
    const entries = { ...base.entries, 'demo:monster/rat': { kind: 'monster', text: { en: { name: 'Rat' } }, data: { cr: Number.NaN } } };
    expect(() => parsePack(pack({ entries }))).toThrow(PackError);
  });
});

describe('the pack file and its hash', () => {
  it('is canonical JSON, so key order does not matter', () => {
    const a = parsePack(pack());
    const reordered = parsePack(Object.fromEntries(Object.entries(pack()).toReversed()));
    expect(packBytes(reordered)).toEqual(packBytes(a));
    expect(utf8Decode(packBytes(a)).startsWith('{"attribution":')).toBe(true);
  });

  it('the hash is SHA-256 of the labelled canonical bytes, base64url', () => {
    const parsed = parsePack(pack());
    expect(packHash(parsed)).toBe(toBase64Url(sha256(labelled(DOMAINS.packHash, packBytes(parsed)))));
  });

  it('changes with any change of content', () => {
    const parsed = parsePack(pack());
    const edited: PackV1 = { ...parsed, version: '1.0.1' };
    expect(packHash(edited)).not.toBe(packHash(parsed));
  });
});

const withExtends = (extra: unknown) => parsePack(pack({ extends: { 'demo:class/wizard': extra } }));

describe('toEnginePack', () => {
  it('maps entries to the engine format, rules to effects', () => {
    const engine = toEnginePack(parsePack(pack()));
    expect(engine.manifest).toEqual({ id: 'demo', ruleset: 'custom', version: '1.0.0', license: 'CC-BY-4.0', attribution: 'Demo attribution' });
    const byId = Object.fromEntries(engine.entries.map((e) => [e.id, e]));
    expect(byId['demo:class/wizard']).toEqual({
      id: 'demo:class/wizard',
      kind: 'class',
      effects: [{ type: 'trait', id: 'demo:trait/arcane' }],
      data: { hitDie: 6 },
    });
    expect(byId['demo:subclass/evoker']).toEqual({ id: 'demo:subclass/evoker', kind: 'subclass', parent: 'demo:class/wizard', effects: [], data: {} });
  });

  it('a pack that declares no engine has nothing for the engine: its entries are in any shape', () => {
    const { engine: _engine, ...ours } = pack({
      entries: {
        'demo:rule/grappling': { kind: 'rule', text: { it: { name: 'Lotta' } }, data: { topic: 'combat', see: ['demo:rule/grappled'] } },
        'demo:spell/odd': { kind: 'spell', text: {}, data: { level: 'third', school: 'odd' } },
      },
    });
    const engine = toEnginePack(parsePack(ours));
    expect(engine.entries).toEqual([]);
    expect(engine.manifest.id).toBe('demo');
  });

  it('the SRD packs are the ruleset srd52', () => {
    const engine = toEnginePack(parsePack(pack({ id: 'srd52', entries: {} })));
    expect(engine.manifest.ruleset).toBe('srd52');
  });

  it("refuses an extends of the pack's own entry with data or rules: the entry says it itself", () => {
    expect(() => toEnginePack(withExtends({ data: { hitDie: 8 } }))).toThrow(PackError);
    expect(() => toEnginePack(withExtends({ rules: { effects: [] } }))).toThrow(PackError);
    expect(() => toEnginePack(withExtends({ text: { it: { name: 'Mago' } } }))).not.toThrow(); // text is not the engine's
  });
});
