// The SRD in the content format: the engine gets back what the vendor's data say, and nothing is lost on the way.
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '@twentide/core';
import { ACTION_LISTS, addingProblems, toEngineEntry, type ContentPack } from '@twentide/core/packs';
import { convertSrd } from '../src/convert.ts';
import { fromRequirement, toContentPack } from '../src/from-engine.ts';
import { loadSource } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';

const before = convertSrd(loadSource(), SRD_OPTIONS);
const pack: ContentPack = toContentPack(before);
const engineOf = (id: string) => {
  const entry = pack.entries[id];
  return entry ? toEngineEntry(id, entry, () => null) : null;
};

/** A list of prerequisites as the one string the engine reads it into (`needsOf`). */
const expression = (list: readonly { level?: number; feature?: string; spell?: string }[]): string =>
  list.map((p) => p.feature ?? p.spell ?? `[level:${p.level}]`).join(',');
/** What an entry of the vendor's data says to the engine, without what is ours alone. */
function engineFacts({ prerequisites, heroicInspiration: _h, withSpell: _w, incapacitates: _i, ...data }: Record<string, unknown>) {
  return prerequisites === undefined || data['requires'] !== undefined ? data : { ...data, requires: expression(prerequisites as []) };
}

describe('the SRD in the content format', () => {
  it('gives the engine every entry back as it was, but the monsters', () => {
    const computed = Object.entries(before.entries).filter(([, e]) => e.kind !== 'monster');
    expect(computed.length).toBe(1427);
    for (const [id, e] of computed) {
      const { effects = [] } = (e.rules ?? {}) as { effects?: unknown[] };
      expect(engineOf(id), id).toEqual({ id, kind: e.kind, ...(e.parent === undefined ? {} : { parent: e.parent }), effects, data: engineFacts(e.data) });
    }
  });

  it('names nothing that is not there', () => {
    expect(addingProblems(pack, [])).toEqual([]);
  });

  it('keeps what is ours alone, outside what the engine sees', () => {
    const ours = Object.entries(pack.entries);
    expect(ours.filter(([, e]) => e.use?.withSpell).length).toBe(10);
    expect(ours.filter(([, e]) => e.use?.inspiration).map(([id, e]) => [id, e.use?.inspiration])).toEqual([
      ['srd52:feature/champion-heroic-warrior', 'turnStart'],
      ['srd52:trait/resourceful', 'longRest'],
    ]);
    expect(ours.filter(([, e]) => e.data?.['incapacitates'] === true).length).toBe(5);
  });

  it('keeps every text', () => {
    for (const [id, e] of Object.entries(before.entries)) {
      for (const lang of ['en', 'it'] as const) expect(Object.values(pack.entries[id]?.text[lang] ?? {}), id).toEqual(Object.values(e.text[lang] ?? {}));
    }
  });
});

const strip = ({ key: _key, multiattack: _m, ...rest }: Record<string, unknown>) => rest;
type Action = { readonly key: string } & Readonly<Record<string, unknown>>;

describe('a monster in the content format', () => {
  const monsters = Object.entries(before.entries).filter(([, e]) => e.kind === 'monster');

  it('keeps every fact and every action in its place', () => {
    expect(monsters.length).toBe(342);
    for (const [id, e] of monsters) {
      const data = pack.entries[id]?.data ?? {};
      expect(Object.keys(data).toSorted(), id).toEqual(Object.keys(e.data).toSorted());
      for (const [name, value] of Object.entries(e.data)) {
        if (!(ACTION_LISTS as readonly string[]).includes(name)) expect(data[name], `${id} ${name}`).toEqual(value);
        else {
          expect((data[name] as Action[]).map(strip), `${id} ${name}`).toEqual((value as Record<string, unknown>[]).map(strip));
        }
      }
    }
  });

  it('names its actions, their texts and what a multiattack counts by key', () => {
    const dragon = pack.entries['srd52:monster/adult-red-dragon'];
    const actions = dragon?.data?.['actions'] as Action[];
    expect(actions.map((a) => a.key)).toEqual(['multiattack', 'rend', 'fire-breath', 'spellcasting']);
    expect(actions[0]?.['multiattack']).toEqual([{ action: 'rend', count: 2 }]);
    expect(dragon?.text.it?.['actions.fire-breath.name']).toBe(before.entries['srd52:monster/adult-red-dragon']?.text.it?.['actions.3.name']);
  });
});

const ids = (kind: string): string[] => Object.keys(pack.entries).filter((id) => pack.entries[id]?.kind === kind);
const hero = (of: Partial<RulesCharacter>, cls = 'srd52:class/fighter', levels = 5): RulesCharacter => ({
  id: 'chr_a',
  species: 'srd52:species/human',
  background: null,
  abilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 },
  classes: [{ class: cls, subclass: levels < 3 ? null : (ids('subclass').find((s) => pack.entries[s]?.parent === cls) ?? null), levels, hpRolls: Array.from({ length: levels }, () => 6) }],
  ...of,
});

describe('the sheets from the content format', () => {
  const entries = Object.fromEntries(
    Object.entries(pack.entries).flatMap(([id, e]) => {
      const engine = engineOf(id);
      return engine ? [[id, { kind: e.kind, ...(e.parent === undefined ? {} : { parent: e.parent }), text: e.text, data: engine.data, rules: { effects: engine.effects } }] as const] : [];
    }),
  );
  const old = srdEngine.loadPacks([before]);
  const now = srdEngine.loadPacks([{ ...before, entries }]);
  const same = (name: string, character: RulesCharacter) => expect(srdEngine.derive(character, now), name).toEqual(srdEngine.derive(character, old));

  it.each(ids('class'))('are the same for %s from level 1 to 20', (cls) => {
    for (let level = 1; level <= 20; level++) same(`${cls} ${level}`, hero({}, cls, level));
  });

  it('are the same for every species, background and feat', () => {
    for (const species of ids('species')) same(species, hero({ species }));
    for (const background of ids('background')) same(background, hero({ background }));
    for (const feat of ids('feat')) same(feat, hero({ choices: { feats: [feat] } }));
  });
});

describe('a requirement of the engine', () => {
  it('is read as the engine reads it: "and" before "or"', () => {
    expect(fromRequirement('[level:4],([str:13]||[dex:13])')).toEqual({ all: [{ level: 4 }, { any: [{ ability: { ability: 'str', score: 13 } }, { ability: { ability: 'dex', score: 13 } }] }] });
    expect(fromRequirement('a,b||!c')).toEqual({ any: [{ all: [{ flag: 'a' }, { flag: 'b' }] }, { not: { flag: 'c' } }] });
    expect(fromRequirement('[level:bard:9]')).toEqual({ classLevel: { class: 'srd52:class/bard', level: 9 } });
  });

  it.each(['[levle:4]', '(a', 'a,', 'a||', '', 'a b', 'a)'])('stops the build when it cannot be read: %s', (text) => {
    expect(() => fromRequirement(text)).toThrow(/requirement/);
  });
});
