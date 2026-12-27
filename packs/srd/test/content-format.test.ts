// The SRD in the content format: the engine gets back what the vendor's data say, and nothing is lost on the way.
import { describe, expect, it } from 'vitest';
import { srdEngine, type RulesCharacter } from '@twentide/core';
import { ACTION_LISTS, addingProblems, toEngineEntry, type ContentPack } from '@twentide/core/packs';
import { convertSrd } from '../src/convert.ts';
import { fromRequirement } from '../src/from-engine.ts';
import { loadSource } from '../src/load.ts';
import { SRD_OPTIONS } from '../src/options.ts';
import { formatOne, sourceEntries, sourceText } from './format-1.ts';

const source = loadSource();
const vendor = sourceEntries(source);
const pack: ContentPack = convertSrd(source, SRD_OPTIONS);
const engineOf = (id: string) => {
  const entry = pack.entries[id];
  return entry ? toEngineEntry(id, entry, () => null) : null;
};

/** A list of prerequisites as the one string the engine reads it into (`needsOf`). */
const expression = (list: readonly { level?: number; feature?: string; spell?: string }[]): string =>
  list.map((p) => p.feature ?? p.spell ?? `[level:${p.level}]`).join(',');
const named = new Set(vendor.flatMap((e) => (e.kind === 'proficiency' ? [`${String(e.data['category'])}:${String(e.data['target'])}`] : [])));
/** A weapon without the proficiencies that have no entry: the pack leaves them out. */
const withNamed = (weapon: { readonly proficiency: readonly string[] }) => ({ ...weapon, proficiency: weapon.proficiency.filter((name) => named.has(name)) });
/** What an entry of the vendor's data says to the engine. */
function engineFacts({ prerequisites, ...rest }: Readonly<Record<string, unknown>>) {
  const data: Readonly<Record<string, unknown>> = rest['weapon'] === undefined ? rest : { ...rest, weapon: withNamed(rest['weapon'] as never) };
  return prerequisites === undefined || data['requires'] !== undefined ? data : { ...data, requires: expression(prerequisites as []) };
}

describe('the SRD in the content format', () => {
  it('gives the engine every entry back as it was, but the monsters', () => {
    const computed = vendor.filter((e) => e.kind !== 'monster');
    expect(computed.length).toBe(1427);
    for (const { id, kind, parent, effects, data } of computed) {
      const said = { id, kind, ...(parent === undefined ? {} : { parent }), effects, data: engineFacts(data) };
      // The damage of this one is ours: the vendor's data leave it to the text.
      if (id === 'srd52:spell/magic-missile') expect(engineOf(id)).toMatchObject(said);
      else if (data['category'] !== 'magic-items') expect(engineOf(id), id).toEqual(said);
    }
  });

  it('adds to a magic item and takes nothing away', () => {
    const magic = vendor.filter((e) => e.data['category'] === 'magic-items');
    expect(magic).toHaveLength(271);
    for (const { id, effects, data } of magic) {
      const got = engineOf(id);
      expect(got?.data, id).toMatchObject(engineFacts(data));
      expect(got?.effects?.slice(0, effects?.length ?? 0), id).toEqual(effects ?? []);
    }
  });

  it('names nothing that is not there', () => {
    expect(addingProblems(pack, [])).toEqual([]);
  });

  it('has weapons that keep the group they are of, and their own name only where it has an entry', () => {
    const names = (id: string) => (pack.entries[id]?.data?.['weapon'] as { proficiency: string[] } | undefined)?.proficiency;
    expect(names('srd52:item/battleaxe')).toEqual(['weapon:martial-weapons']);
    expect(names('srd52:item/longsword')).toEqual(expect.arrayContaining(['weapon:longswords', 'weapon:martial-weapons']));
  });

  it('keeps what is ours alone, outside what the engine sees', () => {
    const ours = Object.entries(pack.entries);
    expect(ours.filter(([, e]) => e.use?.withSpell).length).toBe(10);
    expect(ours.filter(([, e]) => e.use?.inspiration).map(([id, e]) => [id, e.use?.inspiration])).toEqual([
      ['srd52:feature/champion-heroic-warrior', 'turnStart'],
      ['srd52:trait/resourceful', 'longRest'],
    ]);
    expect(ours.filter(([, e]) => e.data?.['incapacitates'] === true).length).toBe(5);
    expect(ours.filter(([, e]) => e.data?.['hitsAtSlotLevel']).map(([id, e]) => [id, e.data?.['hitsAtSlotLevel']])).toEqual([['srd52:spell/magic-missile', { 1: 3, 2: 4, 3: 5, 4: 6, 5: 7, 6: 8, 7: 9, 8: 10, 9: 11 }]]);
  });

  it('keeps every text', () => {
    for (const [file, { entries }] of Object.entries(source.files)) {
      for (const e of entries) {
        const text = sourceText(source, file, e);
        for (const lang of ['en', 'it'] as const) expect(Object.values(pack.entries[e.id]?.text[lang] ?? {}), e.id).toEqual(Object.values(text[lang]));
      }
    }
  });
});

// The attacks and saves are read from the texts: `activities.test.ts` compares them with the engine's numbers.
const strip = ({ key: _key, multiattack: _m, attack: _attack, save: _save, attackBonus: _bonus, damage: _damage, dc: _dc, ...rest }: Record<string, unknown>) => rest;
type Action = { readonly key: string } & Readonly<Record<string, unknown>>;

describe('a monster in the content format', () => {
  const monsters = vendor.filter((e) => e.kind === 'monster').map((e) => [e.id, e] as const);

  it('keeps every fact and every action in its place', () => {
    expect(monsters.length).toBe(342);
    for (const [id, e] of monsters) {
      const data = pack.entries[id]?.data ?? {};
      // `initiative` and `legendaryUses` come from the official PDF, not from the engine.
      const ours = Object.keys(data).filter((name) => !['initiative', 'legendaryUses'].includes(name) || name in e.data);
      expect(ours.toSorted(), id).toEqual(Object.keys(e.data).toSorted());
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
    expect(actions[0]?.['multiattack']).toEqual([{ action: 'rend', count: 3 }]);
    expect(dragon?.text.it?.['actions.fire-breath.name']).toBe(source.texts.it['monsters']?.['adult-red-dragon.actions.3.name']);
    expect(dragon?.text.it?.['actions.fire-breath.name']).toBeTypeOf('string');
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
  const old = srdEngine.loadPacks([formatOne(source, pack)]);
  const now = srdEngine.loadPacks([pack]);
  /** Without the spells a counter casts, which are ours alone. */
  const sheet = (character: RulesCharacter, packs: typeof now) => {
    const derived = srdEngine.derive(character, packs);
    return { ...derived, resources: derived.resources.map(({ casts: _casts, ...rest }) => rest) };
  };
  const same = (name: string, character: RulesCharacter) => expect(sheet(character, now), name).toEqual(sheet(character, old));

  it.each(ids('class'))('are the same for %s from level 1 to 20', (cls) => {
    for (let level = 1; level <= 20; level++) same(`${cls} ${level}`, hero({}, cls, level));
  });

  it('skip nothing', () => {
    expect(now.skipped).toEqual([]);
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
