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
  explain as explainEngine,
  indexPacks,
  parsePack as parseEnginePack,
  withOriginRules,
  type AttackResult,
  type Character,
  type CustomEffect,
  type DerivedSheet as EngineSheet,
  type ExplainTarget as EngineTarget,
  type InventoryItem,
  type PackIndex,
  type PlayState,
} from 'srd-rules-engine';
import { PackError } from '../packs/errors.ts';
import { toEnginePack } from '../packs/engine.ts';
import { indexIds, type IdIndex } from '../packs/ids.ts';
import { parsePack } from '../packs/schema.ts';
import { srdPlay } from './srd-engine-play.ts';
import { withOverrides } from './overrides.ts';
import {
  RulesError,
  type AbilityKey,
  type AttackSheet,
  type DamageSheet,
  type DerivedSheet,
  type Explained,
  type ExplainTarget,
  type RulesActive,
  type RulesChange,
  type RulesCharacter,
  type RulesEngine,
  type RulesItem,
  type RulesPacks,
  type SpellcastingSheet,
  type SpellFacts,
  type SpellPickSheet,
} from './types.ts';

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
    const spellClasses = new Map(
      ours.flatMap((pack) =>
        Object.entries(pack.entries).flatMap(([id, entry]) => {
          const classes = entry.data['classes'];
          return entry.kind === 'spell' && Array.isArray(classes) ? [[id, classes.filter((c): c is string => typeof c === 'string')] as const] : [];
        }),
      ),
    );
    const spells = new Map(
      ours.flatMap((pack) =>
        Object.entries(pack.entries).flatMap(([id, entry]) => {
          const level = entry.data['level'];
          if (entry.kind !== 'spell' || typeof level !== 'number') return [];
          const facts: SpellFacts = { level, ritual: entry.data['ritual'] === true, concentration: entry.data['concentration'] === true };
          return [[id, facts] as const];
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
      spellClasses: (id: string) => spellClasses.get(ids.resolve(id) ?? '') ?? [],
      spell: (id: string) => spells.get(ids.resolve(id) ?? '') ?? null,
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
    // A spell that no pack holds stays as it is: the engine warns that it is off the list.
    ...(character.spells && { spells: resolveSpells(character.spells, packs) }),
  };
}

function resolveSpells(spells: NonNullable<RulesCharacter['spells']>, packs: RulesPacks): NonNullable<RulesCharacter['spells']> {
  const live = (ids: readonly string[]): string[] => ids.map((id) => packs.resolve(id) ?? id);
  return Object.fromEntries(
    Object.entries(spells).map(([cls, s]) => [packs.resolve(cls) ?? cls, { cantrips: live(s.cantrips), known: live(s.known), prepared: live(s.prepared) }]),
  );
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
function toInventory(items: readonly RulesItem[], packs: RulesPacks, index: PackIndex, active: readonly RulesActive[]): InventoryItem[] {
  // Magic Weapon is set on the item itself: the engine would count it only when the wielder knows the spell.
  const enchanted = new Map<string, number>();
  for (const a of active) {
    const spell = a.kind === 'entry' ? packs.resolve(a.entry) : null;
    const item = a.kind === 'entry' && a.item !== null ? packs.resolve(a.item) : null;
    if (a.kind === 'entry' && spell !== null && item !== null && MAGIC_WEAPON.test(spell)) {
      enchanted.set(item, Math.max(enchanted.get(item) ?? 0, magicWeaponBonus(a.level)));
    }
  }
  return items.flatMap((i) => {
    const id = packs.resolve(i.item);
    const entry = id === null ? undefined : index.get(id);
    if (id === null || !entry) return [];
    const needsAttunement = entry.data.attunement === true;
    const bonus = enchanted.get(id);
    return [{ itemId: id, quantity: i.quantity, equipped: i.equipped && (!needsAttunement || i.attuned), ...(bonus !== undefined && { bonus, magical: true }) }];
  });
}

const MAGIC_WEAPON = /:spell\/magic-weapon$/;
const SHILLELAGH = /:spell\/shillelagh$/;
const SACRED_WEAPON = /\/(channel-divinity|oath-of-devotion)-sacred-weapon$/;
const RAGE = /:feature\/(barbarian-)?rage$/;

/** Magic Weapon (2024): +1, +2 with a slot of level 3 to 5, +3 with level 6 or higher. */
const magicWeaponBonus = (level: number | null): number => ((level ?? 2) >= 6 ? 3 : (level ?? 2) >= 3 ? 2 : 1);

const ENGINE_TARGET = { check: 'skill', hpMax: 'hp' } as const;

function toEngineChange(change: RulesChange): CustomEffect['effects'][number] {
  if (change.kind === 'defense') return { type: 'defense', kind: change.defense, damage: change.damage };
  const target = change.target === 'check' || change.target === 'hpMax' ? ENGINE_TARGET[change.target] : change.target;
  return { type: 'modifier', target, value: change.value };
}

/**
 * What is in effect, in the engine's play state. Spells and items in effect count their own effects; a feature is
 * already held, so only Rage is switched on. Weapons carry Magic Weapon themselves (see `toInventory`).
 */
function toPlay(character: RulesCharacter, packs: RulesPacks, index: PackIndex): PlayState {
  const spells = new Set<string>();
  const custom: CustomEffect[] = [];
  let raging = false;
  let shillelagh: string | undefined;
  let sacredWeapon: string | undefined;
  for (const a of character.active ?? []) {
    if (a.kind === 'custom') {
      if (a.changes.length > 0) custom.push({ id: a.id, name: a.id, effects: a.changes.map(toEngineChange) });
      continue;
    }
    const id = packs.resolve(a.entry);
    if (id === null || MAGIC_WEAPON.test(id)) continue;
    const item = a.item === null ? undefined : (packs.resolve(a.item) ?? undefined);
    if (SHILLELAGH.test(id)) shillelagh = item;
    else if (SACRED_WEAPON.test(id)) sacredWeapon = item;
    else if (RAGE.test(id)) raging = true;
    else if (index.get(id)?.kind !== 'feature') spells.add(id);
  }
  const exhaustion = character.exhaustion ?? 0;
  return {
    ...createPlayState(),
    ...(exhaustion > 0 && { exhaustion }),
    ...(spells.size > 0 && { activeSpells: [...spells] }),
    ...(custom.length > 0 && { customEffects: custom }),
    ...(raging && { raging }),
    ...(shillelagh !== undefined && { shillelagh }),
    ...(sacredWeapon !== undefined && { sacredWeapon }),
  };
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

/** Our override keys the engine forces itself, so that they flow into what derives from them. */
const FLOWING: Readonly<Record<string, string>> = {
  'ability.str': 'ability.str',
  'ability.dex': 'ability.dex',
  'ability.con': 'ability.con',
  'ability.int': 'ability.int',
  'ability.wis': 'ability.wis',
  'ability.cha': 'ability.cha',
  proficiency: 'proficiencyBonus',
};

function toEngine(character: RulesCharacter, inventory: InventoryItem[], play: PlayState, forced: Readonly<Record<string, number>>): Character {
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
    spells: Object.fromEntries(
      Object.entries(character.spells ?? {}).map(([cls, s]) => [cls, { cantrips: [...s.cantrips], known: [...s.known], prepared: [...s.prepared] }]),
    ),
    play,
    story: createStory(),
    asi: picked.asi as Character['asi'],
    feats: picked.feats,
    overrides: { ...forced },
  };
}

/** The character as the engine takes it: with or without what is in effect, and with the overrides it forces. */
function engineCharacter(character: RulesCharacter, packs: RulesPacks, index: PackIndex, withActive: boolean, forceFlowing: boolean): Character {
  const active = withActive ? (character.active ?? []) : [];
  const play = toPlay({ ...character, active }, packs, index);
  const forced = forceFlowing
    ? Object.fromEntries(Object.entries(character.overrides ?? {}).flatMap(([key, o]) => (Object.hasOwn(FLOWING, key) ? [[FLOWING[key] as string, o.value]] : [])))
    : {};
  return toEngine(character, toInventory(character.inventory ?? [], packs, index, active), play, forced);
}

/** Our sheet from the engine's. */
function toSheet(sheet: EngineSheet, packs: RulesPacks, items: readonly RulesItem[]): Omit<DerivedSheet, 'overridden'> {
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
      .map((r) => ({
        id: r.id,
        max: r.max,
        recovery: r.recovery,
        ...(r.shortRegain !== undefined && { shortRegain: r.shortRegain }),
        ...(r.spell !== undefined && { spell: r.spell }),
      })),
    spellcasting: sheet.spellcasters.map(casterOf),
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
}

type SpellcastingResult = EngineSheet['spellcasters'][number];
type SpellPick = NonNullable<SpellcastingResult['lists']['cantrips']>;

const pickOf = (p: SpellPick | undefined): SpellPickSheet | null => (p ? { allowed: p.allowed, chosen: [...p.chosen], pool: [...p.pool] } : null);

/** A casting class on the sheet: its numbers, its lists, and what it can cast now. */
function casterOf(c: SpellcastingResult): SpellcastingSheet {
  const { lists } = c;
  const castable = lists.preparation === 'known' ? lists.known : lists.prepared;
  return {
    class: c.classId,
    ability: c.ability,
    saveDc: c.saveDc,
    attackBonus: c.attackBonus,
    preparation: lists.preparation,
    maxSpellLevel: lists.maxSpellLevel,
    cantrips: pickOf(lists.cantrips),
    known: pickOf(lists.known),
    prepared: pickOf(lists.prepared),
    alwaysPrepared: [...lists.alwaysPrepared],
    ready: [...new Set([...(lists.cantrips?.chosen ?? []), ...(castable?.chosen ?? []), ...lists.alwaysPrepared])],
  };
}

function prepared(character: RulesCharacter, packs: RulesPacks): { resolved: RulesCharacter, index: PackIndex } {
  const index = indexes.get(packs);
  if (!index) throw new RulesError('bad-pack', 'packs not loaded by this engine');
  const resolved = resolveCharacter(character, packs);
  checkCharacter(resolved);
  return { resolved, index };
}

function derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet {
  const { resolved, index } = prepared(character, packs);
  return inEngine(() => {
    const items = character.inventory ?? [];
    const sheetOf = (withActive: boolean, forceFlowing: boolean): Omit<DerivedSheet, 'overridden'> =>
      toSheet(deriveSheet(engineCharacter(resolved, packs, index, withActive, forceFlowing), index), packs, items);
    const full = sheetOf(true, true);
    const overrides = Object.entries(resolved.overrides ?? {});
    if (overrides.length === 0) return { ...full, overridden: {} };
    const plain = sheetOf(false, true);
    // What a forced ability or proficiency bonus would be is read from a derivation that does not force it.
    const unforced = overrides.some(([key]) => Object.hasOwn(FLOWING, key)) ? sheetOf(false, false) : plain;
    return withOverrides(full, plain, unforced, overrides);
  });
}

function toEngineTarget(target: ExplainTarget, packs: RulesPacks): EngineTarget | null {
  if (target.kind === 'skill') return { kind: 'skill', id: packs.resolve(target.id) ?? target.id };
  if (target.kind === 'attack') {
    const id = packs.resolve(target.source);
    return id === null ? null : { kind: 'attack', itemId: id };
  }
  if (target.kind === 'save') return { kind: 'save', ability: target.ability };
  return { kind: target.kind };
}

/** The override key of a number of the sheet, when it has one. */
function keyOf(target: ExplainTarget): string | null {
  if (target.kind === 'save') return `save.${target.ability}`;
  if (target.kind === 'skill') return `skill.${target.id}`;
  if (target.kind === 'attack' || target.kind === 'passivePerception') return null;
  return target.kind;
}

/** The number as our sheet shows it, overrides and effects included. */
function shown(sheet: DerivedSheet, target: ExplainTarget): number | null {
  switch (target.kind) {
    case 'ac':
      return sheet.armorClass;
    case 'initiative':
      return sheet.initiative;
    case 'speed':
      return sheet.speed;
    case 'passivePerception':
      return sheet.passivePerception;
    case 'spellDc':
      return sheet.spellcasting[0]?.saveDc ?? null;
    case 'spellAttack':
      return sheet.spellcasting[0]?.attackBonus ?? null;
    case 'save':
      return sheet.saves[target.ability].bonus;
    case 'skill':
      return sheet.skills.find((s) => s.id === target.id)?.bonus ?? null;
    case 'attack':
      return sheet.attacks.find((a) => a.source === target.source)?.attackBonus ?? null;
  }
}

function explain(character: RulesCharacter, packs: RulesPacks, target: ExplainTarget): Explained | null {
  const { resolved, index } = prepared(character, packs);
  const engineTarget = toEngineTarget(target, packs);
  if (engineTarget === null) return null;
  const ours = derive(character, packs);
  return inEngine(() => {
    const engineChar = engineCharacter(resolved, packs, index, true, true);
    const result = explainEngine(engineTarget, deriveSheet(engineChar, index), engineChar, index);
    const total = shown(ours, target);
    if (!result || total === null) return null;
    const key = keyOf(target);
    return {
      total,
      forced: key !== null && Object.hasOwn(ours.overridden, key),
      parts: result.lines.map((l) => ({ part: l.part, value: l.value, ref: l.ref ?? null })),
    };
  });
}

export const srdEngine: RulesEngine = Object.freeze({ version: VERSION, loadPacks, derive, explain, play: srdPlay });
