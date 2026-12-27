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
  type Effect as EngineEffect,
  type ExplainTarget as EngineTarget,
  type InventoryItem,
  type PackIndex,
  type PlayState,
} from 'srd-rules-engine';
import { heldOutsideList } from 'srd-rules-engine/engine/spellsHeld';
import { parseAnyPack } from '../packs/any.ts';
import { composePacks, type Composed, type Skipped } from '../packs/engine.ts';
import { indexIds, type IdIndex } from '../packs/ids.ts';
import { indexCasting } from './casting.ts';
import { indexCharges } from './charges.ts';
import { passiveHindrance } from './condition-rolls.ts';
import { givenBy, withLent } from './srd-engine-active.ts';
import { choicesOf, improvementsOf, subclassDueOf } from './srd-engine-choices.ts';
import { grantedWarnings, outsideClasses, withGranted, withTotalLevel } from './srd-engine-granted.ts';
import { knownHitDice, missingClassWarnings, withMissingClasses, type Completed } from './srd-engine-missing.ts';
import { srdPlay } from './srd-engine-play.ts';
import { initiativeRolls, skillRolls } from './srd-engine-rolls.ts';
import { grantedOf } from './srd-engine-spells.ts';
import { withUnattuned } from './srd-engine-unattuned.ts';
import { indexMakes } from './making.ts';
import { indexModes, type ModeIndex } from './modes.ts';
import { byLiveKey, counterIds, liveChoiceKey } from './stored-ids.ts';
import { indexFacts } from './pack-facts.ts';
import { levelBonus, overrideKeys, overridesOn, resolveOverrides, withOverrides } from './overrides.ts';
import {
  RulesError,
  type AbilityKey,
  type AttackSheet,
  type DamageSheet,
  type DerivedSheet,
  type Explained,
  type ExplainTarget,
  type Given,
  type ProficiencyLevel,
  type RulesActive,
  type RulesChange,
  type RulesCharacter,
  type RulesEngine,
  type RulesItem,
  type RulesPacks,
  type SpellcastingSheet,
  type SpellPickSheet,
} from './types.ts';

const VERSION = 'srd-rules-engine@3bab163';
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const indexes = new WeakMap<RulesPacks, PackIndex>();
/** The entry of each proficiency and language the engine names by slug (`all-armor`, `common`). */
const slugIds = new WeakMap<RulesPacks, ReadonlyMap<string, string>>();

/** The counters that start empty and are filled in play, by id. */
const filledInPlay = new WeakMap<RulesPacks, ReadonlySet<string>>();

/** The spells each counter casts, by the counter's id. */
const castByCounter = new WeakMap<RulesPacks, ReadonlyMap<string, readonly string[]>>();

/** `kind/slug` to the first loaded entry of that kind and slug, for the kinds the engine names by slug. */
function slugIndex(ids: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of ids) {
    const match = /^[^:]+:(proficiency|language|item|skill|condition)\/(.+)$/.exec(id);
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

/** The same name can be found missing by more than one check. */
const onlyOnce = (skipped: readonly Skipped[]): Skipped[] => [...new Map(skipped.map((s) => [JSON.stringify([s.pack, s.entry, s.problem, s.what]), s])).values()];

const why = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function loadPacks(packs: readonly unknown[]): RulesPacks {
  return inEngine(() => {
    const ours = packs.map((pack, i) => {
      try {
        return parseAnyPack(pack);
      } catch (error) {
        throw new RulesError('bad-pack', `pack ${i}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    // The SRD first, then by id, whatever order the files came in: the table and a phone must name the same entry.
    ours.sort((a, b) => Number(b.id === 'srd52') - Number(a.id === 'srd52') || a.id.localeCompare(b.id));
    let composed: Composed;
    let ids: IdIndex;
    try {
      ids = indexIds(ours);
      composed = composePacks(ours);
    } catch (error) {
      throw new RulesError('bad-pack', why(error));
    }
    const { entries } = composed;
    const parsed = composed.engine.map((pack) => {
      try {
        return withOriginRules(parseEnginePack(pack));
      } catch (error) {
        throw new RulesError('bad-pack', `pack ${pack.manifest.id}: ${why(error)}`);
      }
    });
    const index = indexPacks(...parsed);
    const { hitDice, spells, spellClasses, attuned } = indexFacts(ours, index);
    const inspiration = new Map(entries.flatMap((e) => (e.play.inspiration === undefined ? [] : [[e.id, e.play.inspiration] as const])));
    const filled = new Set(entries.flatMap((e) => e.play.counters.flatMap((c) => (c.fills === 'play' ? [c.id] : []))));
    const incapacitating = new Set(entries.flatMap((e) => (e.play.incapacitates ? [e.id] : [])));
    const resolve = (id: string): string | null => ids.resolve(id);
    const counter = counterIds(ours, resolve);
    const modes: ModeIndex = indexModes(entries, resolve);
    const spellOf = (id: string): string | null => {
      const live = ids.resolve(id);
      return live !== null && spells.has(live) ? live : null;
    };
    const casting = indexCasting(entries, spellOf);
    const charges = indexCharges(entries, index);
    const makes = indexMakes(entries, resolve);
    const handle: RulesPacks = Object.freeze({
      engine: VERSION,
      // Every entry of every pack, whether or not the engine computes it: a character may use a text-only entry.
      ids: new Set(ours.flatMap((pack) => Object.keys(pack.entries))),
      resolve,
      counter,
      hitDie: (id: string) => hitDice.get(ids.resolve(id) ?? '') ?? null,
      attunement: (id: string) => attuned.has(ids.resolve(id) ?? ''),
      charges: (id: string) => charges.get(ids.resolve(id) ?? '') ?? null,
      spellClasses: (id: string) => spellClasses.get(ids.resolve(id) ?? '') ?? [],
      spell: (id: string) => spells.get(ids.resolve(id) ?? '') ?? null,
      rollDie: (id: string) => {
        const found = index.get(ids.resolve(id) ?? '')?.effects?.find((e) => e.type === 'rollDie');
        return found?.type === 'rollDie' ? { die: found.die, on: found.on } : null;
      },
      heroicInspiration: (id: string) => inspiration.get(ids.resolve(id) ?? '') ?? null,
      modes: (id: string) => modes.modes.get(ids.resolve(id) ?? '') ?? null,
      optionOf: (id: string) => modes.parents.get(ids.resolve(id) ?? '') ?? null,
      livesWith: (resource: string) => modes.counters.get(counter(resource)) ?? null,
      incapacitates: (id: string) => incapacitating.has(ids.resolve(id) ?? ''),
      withSpell: (id: string) => casting.withSpell.has(ids.resolve(id) ?? ''),
      makes: (id: string) => makes.get(ids.resolve(id) ?? '') ?? null,
      skipped: onlyOnce([...composed.skipped, ...modes.skipped, ...casting.skipped]),
    });
    indexes.set(handle, index);
    filledInPlay.set(handle, filled);
    castByCounter.set(handle, casting.casts);
    slugIds.set(handle, slugIndex(handle.ids));
    return handle;
  });
}

/** The character with every content id resolved through aliases; one that no loaded pack has stays, with a warning. */
function resolveCharacter(character: RulesCharacter, packs: RulesPacks): RulesCharacter {
  const live = (id: string): string => packs.resolve(id) ?? id;
  return {
    ...character,
    species: live(character.species),
    background: character.background === null ? null : live(character.background),
    classes: character.classes.map((cl) => ({ ...cl, class: live(cl.class), subclass: cl.subclass === null ? null : live(cl.subclass) })),
    // A spell that no pack holds stays as it is: the engine warns that it is off the list.
    ...(character.spells && { spells: resolveSpells(character.spells, packs) }),
    ...(character.choices && { choices: resolveChoices(character.choices, packs) }),
    ...(character.granted && { granted: [...new Set(character.granted.map(live))] }),
    ...(character.overrides && { overrides: resolveOverrides(character.overrides, packs) }),
  };
}

/**
 * Picks with their entry ids resolved through aliases, and keys with the entry that offers the choice resolved too.
 * A value that is no id (`skill:stealth`, `cha`) stays as it is; so does what no pack holds, which the engine warns
 * about.
 */
function resolveChoices(choices: Readonly<Record<string, unknown>>, packs: RulesPacks): Record<string, unknown> {
  const live = (value: unknown): unknown => (typeof value === 'string' ? (packs.resolve(value) ?? value) : value);
  const picks = Object.fromEntries(Object.entries(choices).map(([key, value]) => [key, Array.isArray(value) ? value.map(live) : value]));
  return byLiveKey(picks, (key) => liveChoiceKey(key, (id) => packs.resolve(id)));
}

/** The lists by live class and spell, sorted; a class or a spell saved under an old id and a live one counts once. */
function resolveSpells(spells: NonNullable<RulesCharacter['spells']>, packs: RulesPacks): NonNullable<RulesCharacter['spells']> {
  const live = (id: string): string => packs.resolve(id) ?? id;
  const merged = new Map<string, NonNullable<RulesCharacter['spells']>[string]>();
  for (const [cls, s] of Object.entries(spells)) {
    const before = merged.get(live(cls));
    const list = (name: 'cantrips' | 'known' | 'prepared'): string[] => [...new Set([...(before?.[name] ?? []), ...s[name].map(live)])].toSorted();
    merged.set(live(cls), { cantrips: list('cantrips'), known: list('known'), prepared: list('prepared') });
  }
  return Object.fromEntries(merged);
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
  const charged = new Set<string>();
  return items.flatMap((i) => {
    const id = packs.resolve(i.item);
    const entry = id === null ? undefined : index.get(id);
    if (id === null || !entry) return [];
    const needsAttunement = entry.data.attunement === true;
    const bonus = enchanted.get(id);
    const equipped = i.equipped && (!needsAttunement || i.attuned) && !charged.has(id);
    if (equipped && packs.charges(id) !== null) charged.add(id);
    return [{ itemId: id, quantity: i.quantity, equipped, ...(bonus !== undefined && { bonus, magical: true }) }];
  });
}

// The engine has rules of its own for these four of the SRD. An entry of another pack with the same slug is not one of them.
const MAGIC_WEAPON = /^srd52:spell\/magic-weapon$/;
const SHILLELAGH = /^srd52:spell\/shillelagh$/;
const SACRED_WEAPON = /^srd52:feature\/(channel-divinity|oath-of-devotion)-sacred-weapon$/;
const RAGE = /^srd52:feature\/(barbarian-)?rage$/;

/** Magic Weapon (2024): +1, +2 with a slot of level 3 to 5, +3 with level 6 or higher. */
const magicWeaponBonus = (level: number | null): number => ((level ?? 2) >= 6 ? 3 : (level ?? 2) >= 3 ? 2 : 1);

const ENGINE_TARGET = { check: 'skill', hpMax: 'hp' } as const;

function toEngineChange(change: RulesChange): CustomEffect['effects'][number] {
  if (change.kind === 'defense') return { type: 'defense', kind: change.defense, damage: change.damage };
  const target = change.target === 'check' || change.target === 'hpMax' ? ENGINE_TARGET[change.target] : change.target;
  return { type: 'modifier', target, value: change.value };
}

/**
 * What is granted and what is in effect, in the engine's play state. A granted entry counts as held. One in effect counts
 * its own effects, unless the character holds it: of those, only Rage is switched on. Weapons carry Magic Weapon
 * themselves (see `toInventory`).
 */
function toPlay(character: RulesCharacter, packs: RulesPacks, held: ReadonlySet<string>): PlayState {
  const spells = new Set<string>();
  const granted = (character.granted ?? []).map((id) => ({ type: 'trait' as const, id }));
  // No effect of the state has this id: theirs start with `eff_`.
  const custom: CustomEffect[] = granted.length > 0 ? [{ id: 'granted', name: 'granted', effects: granted }] : [];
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
    else if (!held.has(id)) spells.add(id);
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

interface Prepared {
  readonly resolved: RulesCharacter;
  readonly index: PackIndex;
  /** The entries the character has without what is in effect. */
  readonly held: ReadonlySet<string>;
  readonly standIns: Completed['standIns'];
  /** What is granted outside the character's classes. */
  readonly outside: ReadonlySet<string>;
}

/** The character as the engine takes it: with or without what is in effect, and with the overrides it forces. */
function engineCharacter({ resolved: character, index, held }: Prepared, packs: RulesPacks, withActive: boolean, forceFlowing: boolean): Character {
  const active = withActive ? (character.active ?? []) : [];
  const play = toPlay({ ...character, active }, packs, held);
  const forced = forceFlowing
    ? Object.fromEntries(Object.entries(character.overrides ?? {}).flatMap(([key, o]) => (Object.hasOwn(FLOWING, key) ? [[FLOWING[key] as string, o.value]] : [])))
    : {};
  return toEngine(character, toInventory(character.inventory ?? [], packs, index, active), play, forced);
}

/** The engine has no entry for one of a pack without rules: shown, not computed, and not unknown. */
const textOnly = (w: EngineSheet['warnings'][number], packs: RulesPacks): boolean =>
  w.code === 'unknownEntry' && typeof w.params?.['id'] === 'string' && packs.resolve(w.params['id']) !== null;

/** Every string the character holds, as a key or as a value. */
const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, held]) => [key, ...stringsIn(held)]) : [];
};

/** The entries a pack names and no pack has, which the character does not name: the DM's list says them, no sheet is at fault. */
function packsOwn(character: RulesCharacter, packs: RulesPacks): ReadonlySet<string> {
  const missing = packs.skipped.filter((s) => s.problem === 'missing').map((s) => s.what);
  if (missing.length === 0) return new Set();
  const named = new Set(stringsIn(character));
  return new Set(missing.filter((id) => !named.has(id)));
}

const RAGE_RESISTANCES = ['bludgeoning', 'piercing', 'slashing'];

type Raged = Pick<DerivedSheet, 'attacks' | 'defenses'>;

/**
 * What Rage changes on a sheet: the engine is told of it and counts it only in its rolls. The advantage on Strength and
 * the ban on spells stay in the feature's text.
 */
function withRage(sheet: Raged, facts: EngineSheet['facts']): Raged {
  const bonus = Number(facts.find((f) => f.kind === 'rageDamage')?.params['n'] ?? 0);
  const stronger = (d: DamageSheet | null): DamageSheet | null => (d && { ...d, bonus: d.bonus + bonus });
  return {
    attacks: sheet.attacks.map((a) => (a.ability === 'str' ? { ...a, damage: stronger(a.damage), twoHandedDamage: stronger(a.twoHandedDamage) } : a)),
    defenses: { ...sheet.defenses, resistance: [...new Set([...sheet.defenses.resistance, ...RAGE_RESISTANCES])] },
  };
}

/** Our sheet from the engine's. */
function toSheet(sheet: EngineSheet, character: Character, { resolved, index, standIns, outside }: Prepared, packs: RulesPacks, items: readonly RulesItem[]): Omit<DerivedSheet, 'overridden'> {
  const combat: Raged = {
    attacks: allAttacks(sheet).map(attackOf),
    defenses: {
      resistance: [...sheet.defenses.resistance],
      immunity: [...sheet.defenses.immunity],
      vulnerability: [...sheet.defenses.vulnerability],
    },
  };
  const unnamed = packsOwn(resolved, packs);
  const pact = sheet.spellcasters.some((c) => c.pact);
  const slugs = slugIds.get(packs) ?? new Map<string, string>();
  // Languages are language entries; tools are items, or proficiencies when the pack has no item for them.
  const kinds = { armor: ['proficiency'], weapon: ['proficiency'], tool: ['proficiency', 'item'], language: ['language'] } as const;
  const held = (kind: keyof typeof kinds): string[] =>
    sheet.proficiencies[kind].map((slug) => kinds[kind].map((k) => slugs.get(`${k}/${slug}`)).find((id) => id !== undefined) ?? slug);
  return {
    level: sheet.level,
    proficiencyBonus: sheet.proficiencyBonus,
    hitPoints: { max: sheet.hitPoints.max, hitDice: knownHitDice(sheet.hitPoints.hitDice, standIns) },
    abilities: byAbility((k) => ({ score: sheet.abilities[k].score, modifier: sheet.abilities[k].modifier })),
    abilityModifiers: byAbility((k) => sheet.abilities[k].modifier),
    saves: byAbility((k) => ({ bonus: sheet.saves[k].bonus, proficient: sheet.saves[k].proficient })),
    skills: sheet.skills.map((s) => ({ id: s.id, ability: s.ability, bonus: s.bonus, proficient: s.proficient, level: levelOf(sheet, character, index, s), rolls: skillRolls(sheet, s.id, character, index) })),
    passivePerception: sheet.passivePerception,
    initiative: sheet.initiative,
    initiativeRolls: initiativeRolls(sheet),
    speed: sheet.speed ?? null,
    movement: feetOf(sheet.movement),
    senses: feetOf(sheet.senses),
    size: sheet.size ?? null,
    proficiencies: { armor: held('armor'), weapon: held('weapon'), tool: held('tool'), language: held('language') },
    armorClass: sheet.armorClass.value,
    attacksPerAction: sheet.attacksPerAction,
    attunement: { used: items.filter((i) => i.attuned).length, max: sheet.attunement.max },
    ...withGranted(sheet, resolved.granted ?? [], packs),
    // The engine names every condition as the SRD's; one that only another pack has is that pack's.
    conditionImmunities: sheet.conditionImmunities.map((id) => (packs.resolve(id) === null ? (slugs.get(`condition/${id.slice(id.indexOf('/') + 1)}`) ?? id) : id)),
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
        ...(filledInPlay.get(packs)?.has(r.id) && { fills: 'play' as const }),
        ...(r.shortRegain !== undefined && { shortRegain: r.shortRegain }),
        ...(r.spell !== undefined && { spell: r.spell }),
        ...castsOf(packs, r.id),
        kind: r.kind,
        ...(r.entry !== undefined && { entry: r.entry }),
        ...countsOf(sheet, r.covers),
        ...(r.pool && { pool: true as const }),
      })),
    facts: sheet.facts.map((f) => ({ kind: f.kind, params: { ...f.params } })),
    critRange: sheet.critRange,
    featureValues: Object.fromEntries(Object.entries(sheet.featureValues).map(([id, values]) => [id, values.map((v) => ({ name: v.name, value: v.value }))])),
    spends: Object.fromEntries(Object.entries(sheet.spends).map(([id, s]) => [id, { cost: s.cost, resource: s.resource, ...(s.own !== undefined && { own: s.own.mode }) }])),
    grantedSpells: grantedOf(sheet, index),
    spellcasting: sheet.spellcasters.map((c) => casterOf(c, sheet, index)),
    ...(character.play.raging ? withRage(combat, sheet.facts) : combat),
    choices: choicesOf(sheet, index, packs, slugs),
    improvements: improvementsOf(sheet, index),
    subclassDue: subclassDueOf(character, index),
    warnings: [
      ...missingClassWarnings(packs, standIns),
      ...grantedWarnings(sheet, resolved.granted ?? [], outside, index),
      ...sheet.warnings.filter((w) => w.code !== 'attunementTooMany' && !textOnly(w, packs) && !(w.code === 'unknownEntry' && unnamed.has(String(w.params?.['id'])))).map((w) => ({ code: w.code, params: { ...w.params } })),
      ...attunementOver(items, sheet.attunement.max),
    ],
  };
}

function castsOf(packs: RulesPacks, counter: string): { casts?: readonly string[] } {
  const casts = castByCounter.get(packs)?.get(counter);
  return casts ? { casts } : {};
}

/** The features of the sheet a class counter stands for; the engine names them by a pattern on their slug. */
function countsOf(sheet: EngineSheet, covers: string | undefined): { counts?: string[] } {
  if (covers === undefined) return {};
  const pattern = new RegExp(covers);
  const counts = sheet.features.filter((id) => pattern.test(id.slice(id.indexOf('/') + 1)));
  return counts.length > 0 ? { counts } : {};
}

/**
 * What active effects add to an armor class, apart from the base they may change (Mage Armor, a mode's own formula):
 * the engine lists the base, the formula's abilities, the shield and the floor first, then the bonuses.
 */
function armorBonus(sheet: EngineSheet, index: PackIndex): number {
  const { parts } = sheet.armorClass;
  const flat = (effects: readonly EngineEffect[]): EngineEffect[] => effects.flatMap((e) => (e.type === 'when' ? flat(e.effects) : [e]));
  const effectsOf = (feature: string | undefined): EngineEffect[] => (feature === undefined ? [] : flat(index.get(feature)?.effects ?? []));
  const sum = (list: typeof parts): number => list.reduce((total, p) => total + p.value, 0);
  const features = parts.filter((p) => p.source === 'feature');
  const plain = sum(parts.filter((p) => p.source !== 'feature'));
  const [first] = features;
  const formula = effectsOf(first?.feature).some(
    (e) => e.type === 'unarmoredDefense' && parts[0]?.source === 'base' && e.base === parts[0].value && e.add.reduce((total, a) => total + sheet.abilities[a].modifier, 0) === first?.value,
  );
  const based = formula ? plain + (first?.value ?? 0) : plain;
  const rest = formula ? features.slice(1) : features;
  const floor = effectsOf(rest[0]?.feature).some((e) => e.type === 'armorClassFloor' && e.value === based + (rest[0]?.value ?? 0));
  return sum(floor ? rest.slice(1) : rest);
}

/** The engine says how a bonus is made only when asked to explain it. */
function levelOf(sheet: EngineSheet, character: Character, index: PackIndex, skill: EngineSheet['skills'][number]): ProficiencyLevel {
  const parts = explainEngine({ kind: 'skill', id: skill.id }, sheet, character, index)?.lines.map((l) => l.part) ?? [];
  if (parts.includes('expertise')) return 'expertise';
  if (skill.proficient) return 'proficient';
  return parts.includes('halfProficiency') ? 'half' : 'none';
}

type SpellcastingResult = EngineSheet['spellcasters'][number];
type SpellPick = NonNullable<SpellcastingResult['lists']['cantrips']>;

function pickOf(p: SpellPick | undefined, had: ReadonlySet<string>): SpellPickSheet | null {
  if (!p) return null;
  return { allowed: p.allowed, chosen: [...p.chosen], pool: [...p.pool], held: p.pool.filter((id) => had.has(id) && !p.chosen.includes(id)) };
}

/** A casting class on the sheet: its numbers, its lists, and what it can cast now. */
function casterOf(c: SpellcastingResult, sheet: EngineSheet, index: PackIndex): SpellcastingSheet {
  const { lists } = c;
  const pick = (name: 'cantrips' | 'known' | 'prepared'): SpellPickSheet | null => pickOf(lists[name], heldOutsideList(sheet, index, c.classId, name));
  const castable = lists.preparation === 'known' ? lists.known : lists.prepared;
  return {
    class: c.classId,
    ability: c.ability,
    saveDc: c.saveDc,
    attackBonus: c.attackBonus,
    preparation: lists.preparation,
    maxSpellLevel: lists.maxSpellLevel,
    cantrips: pick('cantrips'),
    known: pick('known'),
    prepared: pick('prepared'),
    alwaysPrepared: [...lists.alwaysPrepared],
    ready: [...new Set([...(lists.cantrips?.chosen ?? []), ...(castable?.chosen ?? []), ...lists.alwaysPrepared])],
  };
}

function prepared(character: RulesCharacter, packs: RulesPacks): Prepared {
  const loaded = indexes.get(packs);
  if (!loaded) throw new RulesError('bad-pack', 'packs not loaded by this engine');
  const resolved = resolveCharacter(character, packs);
  checkCharacter(resolved);
  const { index: complete, standIns } = withMissingClasses(resolved, packs, loaded);
  const outside = outsideClasses(resolved, complete);
  const index = withUnattuned(withTotalLevel(complete, outside), resolved.inventory ?? [], (id) => packs.resolve(id));
  const bare: Prepared = { resolved, index, held: new Set(), standIns, outside };
  const on = (resolved.active ?? []).flatMap((a) => {
    const id = a.kind === 'entry' ? packs.resolve(a.entry) : null;
    return id === null || a.kind !== 'entry' ? [] : [{ id, given: a.given }];
  });
  const lend = (held: ReadonlySet<string>): PackIndex => withLent(index, on.filter(({ id }) => !held.has(id)), (id) => packs.resolve(id));
  // Nobody holds a spell, so with only spells in effect there is nothing to ask.
  if (on.every(({ id }) => index.get(id)?.kind === 'spell')) return { ...bare, index: lend(bare.held) };
  // The engine lists the spells known and prepared too: those count only while in effect.
  const held = inEngine(() => new Set(deriveSheet(engineCharacter(bare, packs, false, true), index).held.filter((id) => index.get(id)?.kind !== 'spell')));
  return { ...bare, held, index: lend(held) };
}

/** What the conditions take from passive Perception, unless the DM fixed it. */
const hindranceOf = (sheet: DerivedSheet, character: RulesCharacter, packs: RulesPacks): ReturnType<typeof passiveHindrance> =>
  Object.hasOwn(sheet.overridden, 'passivePerception') ? null : passiveHindrance(sheet, character.conditions ?? [], packs);

function derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet {
  const sheet = deriveAlone(character, packs);
  const hindrance = hindranceOf(sheet, character, packs);
  return hindrance === null ? sheet : { ...sheet, passivePerception: sheet.passivePerception + hindrance.value };
}

/** The sheet without what the conditions do. */
function deriveAlone(character: RulesCharacter, packs: RulesPacks): DerivedSheet {
  const ready = prepared(character, packs);
  const { resolved, index } = ready;
  return inEngine(() => {
    const items = character.inventory ?? [];
    const sheetOf = (withActive: boolean, forceFlowing: boolean): { sheet: Omit<DerivedSheet, 'overridden'>, armor: () => number } => {
      const engineChar = engineCharacter(ready, packs, withActive, forceFlowing);
      const engineSheet = deriveSheet(engineChar, index);
      return { sheet: toSheet(engineSheet, engineChar, ready, packs, items), armor: () => armorBonus(engineSheet, index) };
    };
    const full = sheetOf(true, true);
    const overrides = Object.entries(overridesOn(resolved.overrides ?? {}, full.sheet.resources));
    if (overrides.length === 0) return { ...full.sheet, overridden: {} };
    const plain = sheetOf(false, true);
    // What a forced ability or proficiency bonus would be is read from a derivation that does not force it.
    const unforced = overrides.some(([key]) => Object.hasOwn(FLOWING, key)) ? sheetOf(false, false) : plain;
    return withOverrides(full.sheet, plain.sheet, unforced.sheet, overrides, full.armor() - plain.armor());
  });
}

function given(entry: string, giver: RulesCharacter | null, packs: RulesPacks): Given | null | undefined {
  const index = indexes.get(packs);
  if (!index) throw new RulesError('bad-pack', 'packs not loaded by this engine');
  const id = packs.resolve(entry);
  return id === null ? undefined : givenBy(index, (x) => packs.resolve(x), id, giver && (() => ({ character: giver, sheet: derive(giver, packs), outside: outsideClasses(resolveCharacter(giver, packs), index) })));
}

type CastingTarget = Extract<ExplainTarget, { readonly class: string }>;
type Parts = Explained['parts'];

/** The target with its content ids resolved through the packs' aliases, or null when one is in no pack. */
function resolveTarget(target: ExplainTarget, packs: RulesPacks): ExplainTarget | null {
  if (target.kind === 'skill') return { ...target, id: packs.resolve(target.id) ?? target.id };
  if (target.kind === 'attack') {
    const source = packs.resolve(target.source);
    return source === null ? null : { ...target, source };
  }
  if (target.kind === 'spellDc' || target.kind === 'spellAttack') {
    const cls = packs.resolve(target.class);
    return cls === null ? null : { ...target, class: cls };
  }
  return target;
}

/** The engine's target; null for a casting class's numbers, which the engine explains for its first class only. */
function toEngineTarget(target: ExplainTarget): EngineTarget | null {
  switch (target.kind) {
    case 'skill':
      return { kind: 'skill', id: target.id };
    case 'attack':
      return { kind: 'attack', itemId: target.source };
    case 'save':
      return { kind: 'save', ability: target.ability };
    case 'spellDc':
    case 'spellAttack':
      return null;
  }
  return { kind: target.kind };
}

/** A casting class's save DC or spell attack taken apart, as the engine takes apart its first class's. */
function castingParts(sheet: EngineSheet, target: CastingTarget): Parts | null {
  const caster = sheet.spellcasters.find((c) => c.classId === target.class);
  if (!caster) return null;
  const total = target.kind === 'spellDc' ? caster.saveDc : caster.attackBonus;
  const lines: Parts = [
    ...(target.kind === 'spellDc' ? [{ part: 'base' as const, value: 8, ref: null }] : []),
    { part: 'ability', value: sheet.abilities[caster.ability].modifier, ref: caster.ability },
    { part: 'proficiency', value: sheet.proficiencyBonus, ref: null },
  ];
  const known = lines.reduce((sum, l) => sum + l.value, 0);
  return known === total ? lines : [...lines, { part: 'other', value: total - known, ref: null }];
}

/** The override keys that force a number of the sheet. */
function keysOf(target: ExplainTarget, sheet: DerivedSheet): string[] {
  switch (target.kind) {
    case 'save':
      return [`save.${target.ability}`];
    case 'skill':
      return [`skill.${target.id}`, overrideKeys.skillLevel(target.id)];
    case 'attack':
      return [overrideKeys.attackBonus(target.source)];
    case 'passivePerception':
      return ['passivePerception', ...sheet.skills.filter((s) => s.id.endsWith('/perception')).flatMap((s) => [`skill.${s.id}`, overrideKeys.skillLevel(s.id)])];
    case 'spellDc':
    case 'spellAttack':
      return [`${target.kind}.${target.class}`, target.kind];
  }
  return [target.kind];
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
      return sheet.spellcasting.find((c) => c.class === target.class)?.saveDc ?? null;
    case 'spellAttack':
      return sheet.spellcasting.find((c) => c.class === target.class)?.attackBonus ?? null;
    case 'save':
      return sheet.saves[target.ability].bonus;
    case 'skill':
      return sheet.skills.find((s) => s.id === target.id)?.bonus ?? null;
    case 'attack':
      return sheet.attacks.find((a) => a.source === target.source)?.attackBonus ?? null;
  }
}

const LEVEL_PARTS: ReadonlySet<Parts[number]['part']> = new Set(['proficiency', 'expertise', 'halfProficiency']);

/** A skill's parts with its proficiency as the sheet shows it, when a level forced by hand differs from the engine's. */
function levelParts(parts: Parts, ours: DerivedSheet, target: ExplainTarget): Parts {
  if (target.kind !== 'skill' || !Object.hasOwn(ours.overridden, overrideKeys.skillLevel(target.id))) return parts;
  const skill = ours.skills.find((s) => s.id === target.id);
  if (!skill) return parts;
  const pb = ours.proficiencyBonus;
  const level: Parts =
    skill.level === 'half'
      ? [{ part: 'halfProficiency', value: levelBonus('half', pb), ref: null }]
      : skill.level === 'none'
        ? []
        : [{ part: 'proficiency', value: pb, ref: null }, ...(skill.level === 'expertise' ? [{ part: 'expertise' as const, value: pb, ref: null }] : [])];
  const kept = parts.filter((p) => !LEVEL_PARTS.has(p.part));
  return [...kept.slice(0, 1), ...level, ...kept.slice(1)];
}

function explain(character: RulesCharacter, packs: RulesPacks, target: ExplainTarget): Explained | null {
  const ready = prepared(character, packs);
  const { index } = ready;
  const live = resolveTarget(target, packs);
  if (live === null) return null;
  const ours = derive(character, packs);
  return inEngine(() => {
    const engineChar = engineCharacter(ready, packs, true, true);
    const engineSheet = deriveSheet(engineChar, index);
    const engineTarget = toEngineTarget(live);
    const parts =
      live.kind === 'spellDc' || live.kind === 'spellAttack'
        ? castingParts(engineSheet, live)
        : engineTarget && explainEngine(engineTarget, engineSheet, engineChar, index)?.lines.map((l) => ({ part: l.part, value: l.value, ref: l.ref ?? null }));
    const total = shown(ours, live);
    if (!parts || total === null) return null;
    const hindrance = live.kind === 'passivePerception' ? hindranceOf(ours, character, packs) : null;
    const hindered: Parts = hindrance === null ? [] : [{ part: 'disadvantage', ...hindrance }];
    return { total, forced: keysOf(live, ours).some((key) => Object.hasOwn(ours.overridden, key)), parts: [...levelParts(parts, ours, live), ...hindered] };
  });
}

export const srdEngine: RulesEngine = Object.freeze({ version: VERSION, loadPacks, derive, given, explain, play: srdPlay });
