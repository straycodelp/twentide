// RulesEngine over the pinned rules engine.
//
// The character is built from the engine's pure constructors, not with createCharacter, which asks `crypto` for
// a UUID: deriving a sheet then touches neither the clock nor randomness. Neither loadPacks nor derive calls
// `structuredClone`; the engine's play and level-up functions do, and need a host shim.
import {
  allAttacks,
  CHARACTER_SCHEMA_VERSION,
  createPlayState,
  createStory,
  deriveSheet,
  indexPacks,
  parsePack as parseEnginePack,
  withOriginRules,
  type AttackResult,
  type Character,
  type InventoryItem,
  type PackIndex,
} from 'srd-rules-engine';
import { PackError } from '../packs/errors.ts';
import { toEnginePack } from '../packs/engine.ts';
import { indexIds, type IdIndex } from '../packs/ids.ts';
import { parsePack } from '../packs/schema.ts';
import { srdPlay } from './srd-engine-play.ts';
import { RulesError, type AbilityKey, type AttackSheet, type DamageSheet, type DerivedSheet, type RulesCharacter, type RulesEngine, type RulesItem, type RulesPacks } from './types.ts';

const VERSION = 'srd-rules-engine@1.47.0';
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const indexes = new WeakMap<RulesPacks, PackIndex>();
/** The entry of each proficiency and language the engine names by slug (`all-armor`, `common`). */
const slugIds = new WeakMap<RulesPacks, ReadonlyMap<string, string>>();

/** `kind/slug` to the first loaded entry of that kind and slug, for the kinds the engine names by slug. */
function slugIndex(ids: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of ids) {
    const match = /^[^:]+:(proficiency|language|item)\/(.+)$/.exec(id);
    if (match && !out.has(`${match[1]}/${match[2]}`)) out.set(`${match[1]}/${match[2]}`, id);
  }
  return out;
}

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
    const attuned = new Set(
      ours.flatMap((pack) => Object.entries(pack.entries).flatMap(([id, entry]) => (entry.kind === 'item' && entry.data['attunement'] === true ? [id] : []))),
    );
    const handle: RulesPacks = Object.freeze({
      engine: VERSION,
      // Every entry of every pack, whether or not the engine computes it: a character may use a text-only entry.
      ids: new Set(ours.flatMap((pack) => Object.keys(pack.entries))),
      resolve: (id: string) => ids.resolve(id),
      hitDie: (id: string) => hitDice.get(ids.resolve(id) ?? '') ?? null,
      attunement: (id: string) => attuned.has(ids.resolve(id) ?? ''),
    });
    indexes.set(handle, index);
    slugIds.set(handle, slugIndex(handle.ids));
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

/**
 * The items whose entry a loaded pack holds, as the engine counts them: an item that asks for attunement is
 * equipped for the engine only once attuned, since until then it does nothing (2024); a weapon or an armor is a plain
 * one by then (`withUnattuned`) and asks for none. Of several worn copies of an item with charges one counts, or the
 * engine would add their charges up. An item no pack holds any more is left out, so the rest of the
 * sheet still derives.
 */
function toInventory(items: readonly RulesItem[], packs: RulesPacks, index: PackIndex): InventoryItem[] {
  return items.flatMap((i) => {
    const id = packs.resolve(i.item);
    const entry = id === null ? undefined : index.get(id);
    if (id === null || !entry) return [];
    const needsAttunement = entry.data.attunement === true;
    return [{ itemId: id, quantity: i.quantity, equipped: i.equipped && (!needsAttunement || i.attuned) }];
  });
}

/** Attuned items over the limit, counted on every attuned item, worn or not. */
function attunementOver(items: readonly RulesItem[], max: number): { code: string, params: Record<string, number> }[] {
  const count = items.filter((i) => i.attuned).length;
  return count > max ? [{ code: 'attunementTooMany', params: { count, max } }] : [];
}

const byAbility = <T>(of: (k: AbilityKey) => T): Record<AbilityKey, T> =>
  Object.fromEntries(ABILITY_KEYS.map((k) => [k, of(k)])) as Record<AbilityKey, T>;

const damageOf = (d: { dice: string, bonus: number, type: string } | undefined): DamageSheet | null =>
  d ? { dice: d.dice, bonus: d.bonus, type: d.type } : null;

function attackOf(a: AttackResult): AttackSheet {
  return {
    source: a.unarmed ? null : a.itemId,
    kind: a.unarmed ? 'unarmed' : a.natural ? 'natural' : a.feature ? 'feature' : 'weapon',
    ability: a.ability,
    attackBonus: a.attackBonus,
    proficient: a.proficient,
    damage: damageOf(a.damage),
    twoHandedDamage: damageOf(a.twoHandedDamage),
    ranged: a.ranged,
    range: { normal: a.range.normal, long: a.range.long ?? null },
    properties: [...a.properties],
    mastery: a.mastery ?? null,
    offHand: a.offHand === true,
    magical: a.magical,
  };
}

const feetOf = (record: Readonly<Record<string, number | { feet: number } | undefined>>): Record<string, number> =>
  Object.fromEntries(Object.entries(record).flatMap(([k, v]) => (v === undefined ? [] : [[k, typeof v === 'number' ? v : v.feet]])));

function toEngine(character: RulesCharacter, inventory: InventoryItem[]): Character {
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
    inventory,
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
    const items = character.inventory ?? [];
    const sheet = deriveSheet(toEngine(resolved, toInventory(items, packs, index)), index);
    const pact = sheet.spellcasters.some((c) => c.pact);
    const slugs = slugIds.get(packs) ?? new Map<string, string>();
    // Languages are language entries; tools are items, or proficiencies when the pack has no item for them.
    const kinds = { armor: ['proficiency'], weapon: ['proficiency'], tool: ['proficiency', 'item'], language: ['language'] } as const;
    const held = (kind: keyof typeof kinds): string[] =>
      sheet.proficiencies[kind].map((slug) => kinds[kind].map((k) => slugs.get(`${k}/${slug}`)).find((id) => id !== undefined) ?? slug);
    return {
      level: sheet.level,
      proficiencyBonus: sheet.proficiencyBonus,
      hitPoints: { max: sheet.hitPoints.max, hitDice: { ...sheet.hitPoints.hitDice } },
      abilities: byAbility((k) => ({ score: sheet.abilities[k].score, modifier: sheet.abilities[k].modifier })),
      abilityModifiers: byAbility((k) => sheet.abilities[k].modifier),
      saves: byAbility((k) => ({ bonus: sheet.saves[k].bonus, proficient: sheet.saves[k].proficient })),
      skills: sheet.skills.map((s) => ({ id: s.id, ability: s.ability, bonus: s.bonus, proficient: s.proficient })),
      passivePerception: sheet.passivePerception,
      initiative: sheet.initiative,
      speed: sheet.speed ?? null,
      movement: feetOf(sheet.movement),
      senses: feetOf(sheet.senses),
      size: sheet.size ?? null,
      proficiencies: { armor: held('armor'), weapon: held('weapon'), tool: held('tool'), language: held('language') },
      armorClass: sheet.armorClass.value,
      attacks: allAttacks(sheet).map(attackOf),
      attacksPerAction: sheet.attacksPerAction,
      attunement: { used: items.filter((i) => i.attuned).length, max: sheet.attunement.max },
      features: [...sheet.features],
      traits: [...sheet.traits],
      feats: [...sheet.feats],
      conditionImmunities: [...sheet.conditionImmunities],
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
      warnings: [
        ...sheet.warnings.filter((w) => w.code !== 'attunementTooMany').map((w) => ({ code: w.code, params: { ...w.params } })),
        ...attunementOver(items, sheet.attunement.max),
      ],
    };
  });
}

export const srdEngine: RulesEngine = Object.freeze({ version: VERSION, loadPacks, derive, play: srdPlay });
