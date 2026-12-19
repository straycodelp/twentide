// The SRD pack: built from the pinned engine's data, nothing lost, ids that never change.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packBytes, PackError, packHash, parsePack, toEnginePack } from '@twentide/core/packs';
import { convertSrd, type SrdSource } from '../src/convert.ts';
import { loadSource, PACK_FILE, SNAPSHOT_FILE } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';

const normalise = (e: { id: string; kind: string; parent?: string; effects?: readonly unknown[]; data?: unknown }) => ({
  id: e.id,
  kind: e.kind,
  parent: e.parent ?? null,
  effects: e.effects ?? [],
  data: e.data ?? {},
});
const source = loadSource();
const built = convertSrd(source, SRD_OPTIONS);
const committedText = readFileSync(PACK_FILE, 'utf8');
const committed = parsePack(JSON.parse(committedText));

describe('the committed pack', () => {
  it('is exactly what the build makes from the pinned data (rerun `npm run build -w @twentide/srd` if not)', () => {
    expect(committedText).toBe(new TextDecoder().decode(packBytes(built)));
  });

  it('is canonical JSON, a pack of this format, with a stable hash', () => {
    expect(committedText).toBe(new TextDecoder().decode(packBytes(committed)));
    expect(packHash(committed)).toBe(packHash(built));
    expect(packHash(committed)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('carries the attribution CC BY 4.0 asks for, and names the engine', () => {
    expect(committed).toMatchObject({ id: 'srd52', version: '5.2.1-twentide.7', licence: 'CC-BY-4.0', languages: ['en', 'it'] });
    expect(committed.attribution).toContain('System Reference Document 5.2.1');
    expect(committed.attribution).toContain('Creative Commons Attribution 4.0');
    expect(committed.engine).toEqual({ name: 'srd-rules-engine', format: 'ebb91e9' });
  });
});

describe('nothing is lost from the source', () => {
  const sourceEntries = Object.values(source.files).flatMap((file) => file.entries);

  it('has every entry once', () => {
    expect(Object.keys(committed.entries).toSorted()).toEqual(sourceEntries.map((e) => e.id).toSorted());
    expect(sourceEntries.length).toBe(1769);
  });

  it('maps back to the engine pack, entry for entry', () => {
    const back = toEnginePack(committed);
        expect(back.entries.map(normalise)).toEqual(sourceEntries.toSorted((a, b) => (a.id < b.id ? -1 : 1)).map(normalise));
    expect(back.manifest).toMatchObject({ id: 'srd52', ruleset: 'srd52', license: 'CC-BY-4.0' });
  });

  it('keeps every text key of both languages, each in exactly one entry', () => {
    for (const lang of ['en', 'it'] as const) {
      const inSource = Object.values(source.texts[lang]).reduce((n, file) => n + Object.keys(file).length, 0);
      const inPack = Object.values(committed.entries).reduce((n, e) => n + Object.keys(e.text[lang] ?? {}).length, 0);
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

  it('makes monsters DM-only and nothing else', () => {
    for (const [id, entry] of Object.entries(committed.entries)) {
      expect(entry.visibility, id).toBe(entry.kind === 'monster' ? 'dm' : undefined);
    }
  });
});

describe('ids never change', () => {
  const snapshot = readFileSync(SNAPSHOT_FILE, 'utf8').trim().split('\n');
  const ids = Object.keys(committed.entries).toSorted();

  it('the snapshot is sorted and has no duplicates', () => {
    expect(snapshot).toEqual(snapshot.toSorted());
    expect(new Set(snapshot).size).toBe(snapshot.length);
  });

  it('no published id has stopped working: each is still an entry, or an alias to one', () => {
    const aliases = committed.aliases ?? {};
    expect(snapshot.filter((id) => !(id in committed.entries) && !(id in aliases))).toEqual([]);
  });

  it('every id is in the snapshot (add new ones with `npm run ids:update -w @twentide/srd`)', () => {
    expect(ids.filter((id) => !snapshot.includes(id))).toEqual([]);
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
