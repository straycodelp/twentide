// RulesEngine over the pinned rules engine: deterministic, no clock, no randomness, inputs untouched.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { srdEngine, RulesError, type RulesCharacter } from '../src/index.ts';

// The SRD pack in our format, as the app loads it (packs/srd).
const rawPacks: unknown[] = [
  JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.15.twentide.json', import.meta.url), 'utf8')) as unknown,
];

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
};

// Values worked out by hand from the SRD 5.2.1, not taken from the engine:
// hit points 6 + 2 at level 1, then 4 + 2 at each of four levels = 32; armor class 10 + Dex 2 = 12;
// save DC 8 + proficiency 3 + Int 3 = 14; spell attack +6; a level 5 full caster has slots 4, 3, 2.
const wizard: RulesCharacter = {
  id: 'char-1',
  species: 'srd52:species/human',
  background: null,
  abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
  classes: [{ class: 'srd52:class/wizard', subclass: 'srd52:subclass/evoker', levels: 5, hpRolls: [6, 4, 4, 4, 4] }],
};

describe('RulesEngine over the engine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('names the engine and its pinned version, for epochStart.engine', () => {
    expect(srdEngine.version).toBe('srd-rules-engine@95ade11');
  });

  it('computes a level 5 wizard from the SRD packs', () => {
    const sheet = srdEngine.derive(wizard, srdEngine.loadPacks(rawPacks));
    expect(sheet).toMatchObject({
      level: 5,
      proficiencyBonus: 3,
      hitPoints: { max: 32 },
      armorClass: 12,
      spellSlots: [4, 3, 2, 0, 0, 0, 0, 0, 0],
    });
    expect(sheet.spellcasting).toMatchObject([{ class: 'srd52:class/wizard', ability: 'int', saveDc: 14, attackBonus: 6, preparation: 'spellbook', maxSpellLevel: 3 }]);
  });

  it('is deterministic without a clock, randomness or host APIs, and leaves its inputs alone', () => {
    vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random called');
    });
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Date.now called');
    });
    vi.stubGlobal('crypto', undefined);
    vi.stubGlobal('structuredClone', undefined);
    const packs = srdEngine.loadPacks(deepFreeze(structuredCloneSafe(rawPacks)));
    const character = deepFreeze(structuredCloneSafe(wizard));
    const first = srdEngine.derive(character, packs);
    const second = srdEngine.derive(character, packs);
    expect(second).toEqual(first);
    expect(first.hitPoints.max).toBe(32);
  });

  it('loads every entry of the SRD pack, monsters included', () => {
    expect(srdEngine.loadPacks(rawPacks).ids.size).toBe(1769);
  });

  it('refuses a malformed pack', () => {
    expect(() => srdEngine.loadPacks([{ not: 'a pack' }])).toThrow(RulesError);
  });

  it('derives without the content the packs do not have, and names it', () => {
    const packs = srdEngine.loadPacks(rawPacks);
    const ghost = { ...wizard, classes: [{ class: 'srd52:class/ghost', subclass: null, levels: 1, hpRolls: [8] }] };
    const missing = (character: typeof wizard) => srdEngine.derive(character, packs).warnings.filter((w) => w.code === 'unknownEntry').map((w) => w.params['id']);
    expect(missing(ghost)).toEqual(['srd52:class/ghost']);
    expect(missing({ ...wizard, species: 'srd52:species/ghost' })).toEqual(['srd52:species/ghost']);
  });

  it('refuses hit point rolls that do not match the levels', () => {
    const packs = srdEngine.loadPacks(rawPacks);
    const bad = { ...wizard, classes: [{ class: 'srd52:class/wizard', subclass: null, levels: 5, hpRolls: [6] }] };
    expect(() => srdEngine.derive(bad, packs)).toThrow(RulesError);
  });
});

/** A deep copy that does not depend on the global the test removes. */
function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
