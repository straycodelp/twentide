// RulesEngine over the pinned rules engine.
//
// The character is built from the engine's pure constructors, not with createCharacter, which asks `crypto` for
// a UUID: deriving a sheet then touches neither the clock nor randomness. Neither loadPacks nor derive calls
// `structuredClone`; the engine's play and level-up functions do, and need a host shim.
import {
  CHARACTER_SCHEMA_VERSION,
  createPlayState,
  createStory,
  deriveSheet,
  indexPacks,
  parsePack as parseEnginePack,
  withOriginRules,
  type Character,
  type PackIndex,
} from 'srd-rules-engine';
import { PackError } from '../packs/errors.ts';
import { toEnginePack } from '../packs/engine.ts';
import { parsePack } from '../packs/schema.ts';
import { RulesError, type DerivedSheet, type RulesCharacter, type RulesEngine, type RulesPacks } from './types.ts';

const VERSION = 'srd-rules-engine@1.47.0';
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const indexes = new WeakMap<RulesPacks, PackIndex>();

/** Runs the engine, reporting its failures as RulesError. */
function inEngine<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof RulesError) throw error;
    throw new RulesError('engine', `the engine failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function loadPacks(packs: readonly unknown[]): RulesPacks {
  return inEngine(() => {
    const parsed = packs.map((pack, i) => {
      try {
        return withOriginRules(parseEnginePack(toEnginePack(parsePack(pack))));
      } catch (error) {
        const why = error instanceof PackError ? error.message : error instanceof Error ? error.message : String(error);
        throw new RulesError('bad-pack', `pack ${i}: ${why}`);
      }
    });
    const index = indexPacks(...parsed);
    const handle: RulesPacks = Object.freeze({ engine: VERSION, ids: new Set(index.keys()) });
    indexes.set(handle, index);
    return handle;
  });
}

function checkCharacter(character: RulesCharacter, packs: RulesPacks): void {
  const known = (id: string | null, what: string): void => {
    if (id !== null && !packs.ids.has(id)) throw new RulesError('unknown-content', `${what} ${id} is in no loaded pack`);
  };
  known(character.species, 'species');
  known(character.background, 'background');
  for (const key of ABILITY_KEYS) {
    const score = character.abilities[key];
    if (!Number.isSafeInteger(score) || score < 1 || score > 30) throw new RulesError('bad-character', `${key} ${score}`);
  }
  for (const cl of character.classes) {
    known(cl.class, 'class');
    known(cl.subclass, 'subclass');
    if (!Number.isSafeInteger(cl.levels) || cl.levels < 1 || cl.levels > 20) {
      throw new RulesError('bad-character', `${cl.class}: ${cl.levels} levels`);
    }
    if (cl.hpRolls.length !== cl.levels || !cl.hpRolls.every((hp) => Number.isSafeInteger(hp) && hp >= 1)) {
      throw new RulesError('bad-character', `${cl.class}: one hit point roll per level`);
    }
  }
}

/** Our character in the engine's model: only the choices that derive a sheet. */
function toEngine(character: RulesCharacter): Character {
  return {
    id: character.id,
    schemaVersion: CHARACTER_SCHEMA_VERSION,
    ruleset: 'srd52',
    name: '',
    choices: {
      species: character.species,
      ...(character.background === null ? {} : { background: character.background }),
    },
    classes: character.classes.map((cl) => ({
      classId: cl.class,
      level: cl.levels,
      hpRolls: [...cl.hpRolls],
      ...(cl.subclass === null ? {} : { subclassId: cl.subclass }),
    })),
    inventory: [],
    abilityBase: { ...character.abilities },
    abilityMethod: 'manual',
    selections: {},
    spells: {},
    play: createPlayState(),
    story: createStory(),
    asi: [],
    feats: [],
    overrides: {},
  };
}

function derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet {
  const index = indexes.get(packs);
  if (!index) throw new RulesError('bad-pack', 'packs not loaded by this engine');
  checkCharacter(character, packs);
  return inEngine(() => {
    const sheet = deriveSheet(toEngine(character), index);
    return {
      level: sheet.level,
      proficiencyBonus: sheet.proficiencyBonus,
      hitPoints: { max: sheet.hitPoints.max },
      armorClass: sheet.armorClass.value,
      spellSlots: [...sheet.spellSlots],
      spellcasting: sheet.spellcasters.map((c) => ({
        class: c.classId,
        ability: c.ability,
        saveDc: c.saveDc,
        attackBonus: c.attackBonus,
      })),
      defenses: {
        resistance: [...sheet.defenses.resistance],
        immunity: [...sheet.defenses.immunity],
        vulnerability: [...sheet.defenses.vulnerability],
      },
      warnings: sheet.warnings.map((w) => ({ code: w.code, params: { ...w.params } })),
    };
  });
}

export const srdEngine: RulesEngine = Object.freeze({ version: VERSION, loadPacks, derive });
