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
import { indexIds, type IdIndex } from '../packs/ids.ts';
import { parsePack } from '../packs/schema.ts';
import { srdPlay } from './srd-engine-play.ts';
import { RulesError, type AbilityKey, type DerivedSheet, type RulesCharacter, type RulesEngine, type RulesPacks } from './types.ts';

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
    const ours = packs.map((pack, i) => {
      try {
        return parsePack(pack);
      } catch (error) {
        throw new RulesError('bad-pack', `pack ${i}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    const parsed = ours.map((pack) => {
      try {
        return withOriginRules(parseEnginePack(toEnginePack(pack)));
      } catch (error) {
        const why = error instanceof PackError ? error.message : error instanceof Error ? error.message : String(error);
        throw new RulesError('bad-pack', `pack ${pack.id}: ${why}`);
      }
    });
    let ids: IdIndex;
    try {
      ids = indexIds(ours);
    } catch (error) {
      throw new RulesError('bad-pack', error instanceof Error ? error.message : String(error));
    }
    const index = indexPacks(...parsed);
    const hitDice = new Map(
      ours.flatMap((pack) =>
        Object.entries(pack.entries).flatMap(([id, entry]) => {
          const die = entry.data['hitDie'];
          return entry.kind === 'class' && typeof die === 'number' ? [[id, die] as const] : [];
        }),
      ),
    );
    const handle: RulesPacks = Object.freeze({
      engine: VERSION,
      // Every entry of every pack, whether or not the engine computes it: a character may use a text-only entry.
      ids: new Set(ours.flatMap((pack) => Object.keys(pack.entries))),
      resolve: (id: string) => ids.resolve(id),
      hitDie: (id: string) => hitDice.get(ids.resolve(id) ?? '') ?? null,
    });
    indexes.set(handle, index);
    return handle;
  });
}

/** The character with every content id resolved through aliases; an id no loaded pack resolves is refused. */
function resolveCharacter(character: RulesCharacter, packs: RulesPacks): RulesCharacter {
  const live = (id: string, what: string): string => {
    const resolved = packs.resolve(id);
    if (resolved === null) throw new RulesError('unknown-content', `${what} ${id} is in no loaded pack`);
    return resolved;
  };
  return {
    ...character,
    species: live(character.species, 'species'),
    background: character.background === null ? null : live(character.background, 'background'),
    classes: character.classes.map((cl) => ({
      ...cl,
      class: live(cl.class, 'class'),
      subclass: cl.subclass === null ? null : live(cl.subclass, 'subclass'),
    })),
  };
}

function checkCharacter(character: RulesCharacter): void {
  for (const key of ABILITY_KEYS) {
    const score = character.abilities[key];
    if (!Number.isSafeInteger(score) || score < 1 || score > 30) throw new RulesError('bad-character', `${key} ${score}`);
  }
  for (const cl of character.classes) {
    if (!Number.isSafeInteger(cl.levels) || cl.levels < 1 || cl.levels > 20) {
      throw new RulesError('bad-character', `${cl.class}: ${cl.levels} levels`);
    }
    if (cl.hpRolls.length !== cl.levels || !cl.hpRolls.every((hp) => Number.isSafeInteger(hp) && hp >= 1)) {
      throw new RulesError('bad-character', `${cl.class}: one hit point roll per level`);
    }
  }
}

/** Our character in the engine's model: only the choices that derive a sheet. */
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string');

/** Our `choices` record in the engine's three fields; anything of the wrong shape is left out. */
function toSelections(choices: Readonly<Record<string, unknown>>) {
  const { feats, asi, ...picks } = choices;
  return {
    selections: Object.fromEntries(Object.entries(picks).filter((e): e is [string, string[]] => stringList(e[1]))),
    feats: stringList(feats) ? feats : [],
    asi: Array.isArray(asi) ? asi.filter(stringList) : [],
  };
}

function toEngine(character: RulesCharacter): Character {
  const picked = toSelections(character.choices ?? {});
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
    selections: picked.selections,
    spells: {},
    play: createPlayState(),
    story: createStory(),
    asi: picked.asi as Character['asi'],
    feats: picked.feats,
    overrides: {},
  };
}

function derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet {
  const index = indexes.get(packs);
  if (!index) throw new RulesError('bad-pack', 'packs not loaded by this engine');
  const resolved = resolveCharacter(character, packs);
  checkCharacter(resolved);
  return inEngine(() => {
    const sheet = deriveSheet(toEngine(resolved), index);
    const pact = sheet.spellcasters.some((c) => c.pact);
    return {
      level: sheet.level,
      proficiencyBonus: sheet.proficiencyBonus,
      hitPoints: { max: sheet.hitPoints.max, hitDice: { ...sheet.hitPoints.hitDice } },
      abilityModifiers: Object.fromEntries(ABILITY_KEYS.map((k) => [k, sheet.abilities[k].modifier])) as Record<AbilityKey, number>,
      armorClass: sheet.armorClass.value,
      spellSlots: [...sheet.spellSlots],
      pactSlots: sheet.pactSlots ? { ...sheet.pactSlots } : null,
      // Pact Magic kept apart comes back alone; a warlock with no other casting has only pact slots.
      shortRestSlots: sheet.pactSlots ? 'pact' : pact ? 'all' : 'none',
      resources: sheet.resources
        .filter((r) => !r.unlimited)
        .map((r) => ({ id: r.id, max: r.max, recovery: r.recovery, ...(r.shortRegain !== undefined && { shortRegain: r.shortRegain }) })),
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

export const srdEngine: RulesEngine = Object.freeze({ version: VERSION, loadPacks, derive, play: srdPlay });
