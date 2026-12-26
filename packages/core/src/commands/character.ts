// Character commands: choices, levels, text. Rules are checked in `rules/check.ts`; handlers check ids and
// consistency.
import * as v from 'valibot';
import { kindOf } from '../packs/schema.ts';
import type { Author, Handler, HandlerResult } from '../pipeline/types.ts';
import type { Dice } from '../rules/dice.ts';
import type { Effect, Roll } from '../log/types.ts';
import { sheetOf } from '../rules/check.ts';
import { keysFor, liveChoiceKey } from '../rules/stored-ids.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { COLOURS, freeArms, PATTERNS, SECOND_COLOURS } from '../state/arms.ts';
import type { Character, CharacterClass, CampaignState } from '../state/types.ts';
import { abilities, abilityKey, characterId, contentId, freeText, name, parseArgs } from './args.ts';
import { done, drop, own, put, refuse, set } from './effects.ts';
import { experienceLimit, levelLends, levelReturns } from './experience-total.ts';

const MAX_LEVELS = 20;

const hp = v.optional(v.union([v.literal('roll'), v.literal('average'), v.pipe(v.number(), v.integer(), v.minValue(1))]), 'average');
// `<entry id>/<choice id>`: the slash is required, so no key is a name such as `__proto__`.
const choiceKey = v.pipe(v.string(), v.maxLength(200), v.regex(/^(feats|asi|[a-z0-9:_-]+\/[a-z0-9:/_-]+)$/));
const strings = v.array(v.pipe(v.string(), v.maxLength(200)));
const emptyText = { backstory: '', notes: '', appearance: '' };

/** The packs players may see, by id; absent when every pack is theirs. */
export type PlayerPacks = ReadonlySet<string> | undefined;

type Known = (id: string, kind: string) => string | null;

/**
 * The id the packs know by, or null when it is not a `kind` of the campaign. For a player, an entry of a DM-only
 * pack is unknown too, so a refusal never tells them it exists.
 */
export function knownTo(packs: RulesPacks, players: PlayerPacks, by: Author): Known {
  return (id, kind) => {
    const live = packs.resolve(id);
    if (live === null || kindOf(live) !== kind) return null;
    return by.isDm || !players || players.has(live.slice(0, live.indexOf(':'))) ? live : null;
  };
}

interface HitPoints {
  readonly value: number
  readonly rolls: readonly Roll[]
}

/** Hit points of one level: the whole die at the first, otherwise the player's number, a roll or the average. */
function hitPoints(die: number, first: boolean, wanted: 'roll' | 'average' | number, dice: Dice): HitPoints | null {
  if (typeof wanted === 'number') return wanted <= die ? { value: wanted, rolls: [] } : null;
  if (first) return { value: die, rolls: [] };
  if (wanted === 'average') return { value: die / 2 + 1, rolls: [] };
  const rolled = dice.roll(die);
  return { value: rolled, rolls: [{ expr: `1d${die}`, results: [rolled], source: 'table' }] };
}

/** A character of the state, or the refusal. */
function withCharacter(state: CampaignState, id: string, run: (c: Character) => HandlerResult): HandlerResult {
  const character = own(state.characters, id);
  return character ? run(character) : refuse('noCharacter');
}

const createSchema = v.strictObject({
  id: characterId,
  name,
  species: contentId,
  background: v.optional(v.nullable(contentId), null),
  abilities,
  class: contentId,
  hp,
  /** The DM's alone. */
  npc: v.optional(v.boolean(), false),
});

function createCharacter(packs: RulesPacks, players: PlayerPacks): Handler['resolve'] {
  return (state, args, dice, by) => {
    const known = knownTo(packs, players, by);
    const a = parseArgs(createSchema, args);
    if (a.npc && !by.isDm) return refuse('permission');
    if (own(state.characters, a.id)) return refuse('exists');
    const species = known(a.species, 'species');
    const background = a.background === null ? null : known(a.background, 'background');
    const cls = known(a.class, 'class');
    const die = cls === null ? null : packs.hitDie(cls);
    if (species === null || (a.background !== null && background === null) || cls === null || die === null) return refuse('unknownContent');
    const points = hitPoints(die, true, a.hp, dice);
    if (!points) return refuse('invalidHp');
    // A player's refusal or colour never tells them of a character nobody plays.
    const party = Object.values(state.characters).filter((c) => by.isDm || c.owner !== null);
    const character: Character = {
      id: a.id,
      owner: by.isDm ? null : by.person,
      npc: a.npc,
      rev: {},
      name: a.name,
      species,
      background,
      abilities: a.abilities,
      classes: [{ class: cls, subclass: null, levels: 1, hpRolls: [points.value] }],
      choices: {},
      granted: {},
      spells: {},
      text: emptyText,
      arms: freeArms(party.map((c) => c.arms)),
      hp: { damage: 0, temp: 0, bonusMax: 0 },
      deathSaves: { successes: 0, failures: 0 },
      hitDice: { used: {} },
      exhaustion: 0,
      conditions: {},
      slots: { used: {}, pactUsed: 0 },
      resources: {},
      concentration: null,
      inspiration: 0,
      experience: 0,
      experienceLent: {},
      forms: { active: null },
      inventory: {},
      coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      effects: {},
      overrides: {},
    };
    return { effects: [put(['characters', a.id], character, undefined)], rolls: points.rolls };
  };
}

const setAbilities: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, abilities }), args);
  return withCharacter(state, a.character, (c) => done(set(['characters', c.id, 'abilities'], a.abilities, c.abilities)));
};

function setOrigin(packs: RulesPacks, players: PlayerPacks, field: 'species' | 'background'): Handler['resolve'] {
  return (state, args, _dice, by) => {
    const known = knownTo(packs, players, by);
    const a = parseArgs(v.strictObject({ character: characterId, [field]: field === 'background' ? v.nullable(contentId) : contentId }), args);
    const wanted = (a as Record<string, string | null>)[field] as string | null;
    const id = wanted === null ? null : known(wanted, field);
    if (wanted !== null && id === null) return refuse('unknownContent');
    return withCharacter(state, a.character as string, (c) => done(set(['characters', c.id, field], id, c[field])));
  };
}

const choiceSchema = v.strictObject({
  character: characterId,
  key: choiceKey,
  value: v.nullable(v.union([strings, v.array(v.array(abilityKey))])),
});

/**
 * Whether a choice names only what the author may see: the entry that offers it and each pick that is an id. A
 * value that is no id (`skill:stealth`, `cha`) is the engine's word for its option; the rules check judges it.
 */
function visibleChoice(a: v.InferOutput<typeof choiceSchema>, packs: RulesPacks, known: Known): boolean {
  const named = (id: string): boolean => {
    const live = packs.resolve(id);
    return live === null || known(live, kindOf(live)) !== null;
  };
  const source = a.key.slice(0, Math.max(0, a.key.lastIndexOf('/')));
  const picks = (a.value ?? []).flatMap((p) => (typeof p === 'string' ? [p] : []));
  return [source, ...picks].every((id) => id === '' || named(id));
}

const chooseFeature = (packs: RulesPacks, players: PlayerPacks): Handler['resolve'] => (state, args, _dice, by) => {
  const a = parseArgs(choiceSchema, args);
  const nested = a.value?.some(Array.isArray) ?? false;
  if (a.value !== null && a.value.length > 0 && nested !== (a.key === 'asi')) return refuse('invalidArgs');
  if (!visibleChoice(a, packs, knownTo(packs, players, by))) return refuse('unknownContent');
  return withCharacter(state, a.character, (c) => {
    const liveOf = (k: string): string => liveChoiceKey(k, (id) => packs.resolve(id));
    const key = liveOf(a.key);
    const before = own(c.choices, key);
    const path = ['characters', c.id, 'choices', key];
    // What is saved under an id retired since is the same choice: it goes with this change.
    const retired = keysFor(c.choices, key, liveOf).flatMap((k) => (k === key ? [] : [drop(['characters', c.id, 'choices', k], c.choices[k])]));
    if (a.value === null) return done(...retired, ...(before === undefined ? [] : [drop(path, before)]));
    return done(...retired, put(path, a.value, before));
  });
};

const levelSchema = v.strictObject({ character: characterId, class: contentId, subclass: v.optional(contentId), hp });

/** The character's levels in a class, under whichever id they are saved. */
export function classIn(c: Character, id: string, packs: RulesPacks): CharacterClass | undefined {
  const live = packs.resolve(id) ?? id;
  return c.classes.find((x) => (packs.resolve(x.class) ?? x.class) === live);
}

const total = (classes: readonly CharacterClass[]): number => classes.reduce((sum, c) => sum + c.levels, 0);

/**
 * Where one class of `c` is kept. What changes a class writes only its own fields, so changes to different fields do
 * not supersede each other's undo: a subclass picked after the party's level leaves that level undoable.
 */
export const classPath = (c: Character, cls: CharacterClass): string[] => ['characters', c.id, 'classes', String(c.classes.indexOf(cls))];

/** One level in a class: the class's entry of `classes` changes, or a new class is added. */
function levelOf(packs: RulesPacks, known: Known, c: Character, a: { class: string, subclass?: string | undefined, hp: 'roll' | 'average' | number }, dice: Dice): HandlerResult {
  const cls = known(a.class, 'class');
  const die = cls === null ? null : packs.hitDie(cls);
  const subclass = a.subclass === undefined ? null : known(a.subclass, 'subclass');
  if (cls === null || die === null || (a.subclass !== undefined && subclass === null)) return refuse('unknownContent');
  if (total(c.classes) >= MAX_LEVELS) return refuse('maxLevel');
  const points = hitPoints(die, false, a.hp, dice);
  if (!points) return refuse('invalidHp');
  const old = classIn(c, cls, packs);
  if (!old) {
    const added: CharacterClass = { class: cls, subclass, levels: 1, hpRolls: [points.value] };
    return { effects: [set(['characters', c.id, 'classes'], [...c.classes, added], c.classes), ...levelLends(c)], rolls: points.rolls };
  }
  const at = classPath(c, old);
  const picked = subclass === null || subclass === old.subclass ? [] : [set([...at, 'subclass'], subclass, old.subclass)];
  return {
    effects: [set([...at, 'levels'], old.levels + 1, old.levels), set([...at, 'hpRolls'], [...old.hpRolls, points.value], old.hpRolls), ...picked, ...levelLends(c)],
    rolls: points.rolls,
  };
}

function gainLevel(packs: RulesPacks, players: PlayerPacks): Handler['resolve'] {
  return (state, args, dice, by) => {
    const a = parseArgs(levelSchema, args);
    return withCharacter(state, a.character, (c) => levelOf(packs, knownTo(packs, players, by), c, a, dice));
  };
}

const levelsSchema = v.strictObject({
  levels: v.pipe(v.array(v.strictObject({ character: characterId, class: contentId, hp })), v.minLength(1)),
});

/** A level for each character named, in one fact; one that would be refused refuses all, naming the character. */
function gainLevels(packs: RulesPacks, players: PlayerPacks): Handler['resolve'] {
  return (state, args, dice, by) => {
    const a = parseArgs(levelsSchema, args);
    if (new Set(a.levels.map((l) => l.character)).size !== a.levels.length) return refuse('invalidArgs');
    const known = knownTo(packs, players, by);
    const effects: Effect[] = [];
    const rolls: Roll[] = [];
    for (const level of a.levels) {
      const c = own(state.characters, level.character);
      const result = c ? levelOf(packs, known, c, level, dice) : refuse('noCharacter');
      if ('reject' in result) return { reject: result.reject.map((r) => ({ ...r, params: { ...r.params, character: level.character } })) };
      effects.push(...result.effects);
      rolls.push(...(result.rolls ?? []));
    }
    return { effects, rolls };
  };
}

const subclassSchema = v.strictObject({ character: characterId, class: contentId, subclass: contentId });

/**
 * The subclass of a class that is due one (`subclassDue`): a choice of the build. Another subclass, or one before its
 * level, is a correction (`correct`).
 */
function chooseSubclass(engine: RulesEngine, packs: RulesPacks, players: PlayerPacks): Handler['resolve'] {
  return (state, args, _dice, by) => {
    const known = knownTo(packs, players, by);
    const a = parseArgs(subclassSchema, args);
    const subclass = known(a.subclass, 'subclass');
    if (subclass === null) return refuse('unknownContent');
    return withCharacter(state, a.character, (c) => {
      const cls = classIn(c, a.class, packs);
      if (!cls) return refuse('noSuchClass');
      if (!(sheetOf(engine, packs, c)?.subclassDue.includes(packs.resolve(cls.class) ?? cls.class) ?? false)) return refuse('notDue');
      return done(set([...classPath(c, cls), 'subclass'], subclass, cls.subclass));
    });
  };
}

const removeLevel = (packs: RulesPacks): Handler['resolve'] => (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, class: contentId }), args);
  return withCharacter(state, a.character, (c) => {
    const old = classIn(c, a.class, packs);
    if (!old) return refuse('noSuchClass');
    if (total(c.classes) <= 1) return refuse('lastLevel');
    const classes =
      old.levels === 1
        ? c.classes.filter((x) => x !== old)
        : c.classes.map((x) => (x === old ? { ...x, levels: x.levels - 1, hpRolls: x.hpRolls.slice(0, -1) } : x));
    return done(set(['characters', c.id, 'classes'], classes, c.classes), ...levelReturns(c));
  });
};

const textSchema = v.variant('field', [
  v.strictObject({ character: characterId, field: v.literal('name'), value: name }),
  v.strictObject({ character: characterId, field: v.picklist(['backstory', 'notes', 'appearance']), value: freeText }),
]);

const setText: Handler['resolve'] = (state, args) => {
  const a = parseArgs(textSchema, args);
  return withCharacter(state, a.character, (c) =>
    a.field === 'name'
      ? done(set(['characters', c.id, 'name'], a.value, c.name))
      : done(set(['characters', c.id, 'text', a.field], a.value, c.text[a.field])),
  );
};

const armsSchema = v.pipe(
  v.strictObject({ character: characterId, colour: v.picklist(COLOURS), second: v.picklist(SECOND_COLOURS), pattern: v.picklist(PATTERNS) }),
  v.check((a) => a.second !== a.colour, 'the two colours must differ'),
);

const setArms: Handler['resolve'] = (state, args) => {
  const { character, ...arms } = parseArgs(armsSchema, args);
  return withCharacter(state, character, (c) => done(set(['characters', c.id, 'arms'], arms, c.arms)));
};

const build = (resolve: Handler['resolve']): Handler => ({ category: 'build', version: 1, resolve });
const advance = (resolve: Handler['resolve']): Handler => ({ category: 'advance', version: 1, resolve, limit: experienceLimit });

/** The handlers that need the campaign's packs. */
export function characterHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  return {
    createCharacter: build(createCharacter(packs, players)),
    setAbilities: build(setAbilities),
    setSpecies: build(setOrigin(packs, players, 'species')),
    setBackground: build(setOrigin(packs, players, 'background')),
    chooseFeature: build(chooseFeature(packs, players)),
    chooseSubclass: build(chooseSubclass(engine, packs, players)),
    gainLevel: advance(gainLevel(packs, players)),
    gainLevels: advance(gainLevels(packs, players)),
    removeLevel: advance(removeLevel(packs)),
    setText: { category: 'text', version: 1, resolve: setText },
    setArms: { category: 'text', version: 1, resolve: setArms },
  };
}
