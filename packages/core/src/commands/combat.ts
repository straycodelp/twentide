// The initiative order and its turns; the ends of effects that turns bring.
import * as v from 'valibot';
import type { Effect, Roll } from '../log/types.ts';
import type { Args, Handler, HandlerResult } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { encounterOf } from '../state/encounters.ts';
import { isNpc, revealOf } from '../state/reveal.ts';
import type { ActiveEffect, CampaignState, Character, CharacterId, Combat, Combatant, CombatantId, Initiative } from '../state/types.ts';
import { anchor, concentrationEnd, hasEnded } from './active.ts';
import { characterId, contentId, name, parseArgs } from './args.ts';
import { encounterId, entrantReveal, MAX_MONSTER_COPIES, monsterAc, monsterEntry, monsterMaxHp } from './encounters.ts';
import { awardEffects, awards } from './experience.ts';
import { experienceLimit, experienceLowest } from './experience-total.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';

const MAX_COMBATANTS = 60;
const MAX_INITIATIVE = 99;
const MAX_BONUS = 50;
/** An effect of this many rounds or fewer ends with the fight. */
const FIGHT_LENGTH = 10;

export const combatId = v.pipe(v.string(), v.regex(/^cmb_[A-Za-z0-9_-]{4,40}$/));
export const combatantId = v.pipe(v.string(), v.regex(/^cbt_[A-Za-z0-9_-]{4,40}$/));
const initiative = v.pipe(v.number(), v.integer(), v.minValue(-MAX_INITIATIVE), v.maxValue(MAX_INITIATIVE));

/** Without `reveal`, a monster or a character marked `npc` takes the campaign's `monsterReveal`; for a character of the party it is not read. */
const entrant = v.variant('kind', [
  v.strictObject({ kind: v.literal('character'), id: combatantId, character: characterId, reveal: v.optional(entrantReveal) }),
  v.strictObject({
    kind: v.literal('monster'),
    id: combatantId,
    name,
    monster: v.nullable(contentId),
    ac: monsterAc,
    maxHp: monsterMaxHp,
    reveal: v.optional(entrantReveal),
  }),
]);
type Entrant = v.InferOutput<typeof entrant>;

const onFight = { combat: combatId };
const startSchema = v.strictObject({ ...onFight, encounter: v.optional(encounterId), combatants: v.pipe(v.array(entrant), v.maxLength(MAX_COMBATANTS)) });
/** One character, or up to `MAX_MONSTER_COPIES` monsters at once; `combatant` is the form of the first builds. */
const addSchema = v.union([
  v.strictObject({ ...onFight, combatant: entrant, initiative: v.nullable(initiative) }),
  v.strictObject({
    ...onFight,
    combatants: v.pipe(
      v.array(entrant),
      v.minLength(1),
      v.maxLength(MAX_MONSTER_COPIES),
      v.check((list) => list.length === 1 || list.every((e) => e.kind === 'monster'), 'a character enters alone'),
    ),
    initiative: v.nullable(initiative),
  }),
]);
const setMonsterSchema = v.pipe(
  v.strictObject({ ...onFight, combatant: combatantId, name: v.optional(name), ac: v.optional(monsterAc), maxHp: v.optional(monsterMaxHp) }),
  v.check((a) => a.name !== undefined || a.ac !== undefined || a.maxHp !== undefined, 'nothing to set'),
);
const oneSchema = v.strictObject({ ...onFight, combatant: combatantId });
const initiativeSchema = v.union([
  v.strictObject({ ...onFight, combatant: combatantId, value: initiative }),
  v.strictObject({ ...onFight, combatant: combatantId, roll: v.strictObject({ bonus: v.optional(v.pipe(v.number(), v.integer(), v.minValue(-MAX_BONUS), v.maxValue(MAX_BONUS))) }) }),
]);
const moveSchema = v.strictObject({ ...onFight, combatant: combatantId, before: v.nullable(combatantId) });
const revealSchema = v.strictObject({ ...onFight, combatant: combatantId, reveal: entrantReveal });
const endSchema = v.strictObject({ ...onFight, concentrations: v.optional(v.pipe(v.array(characterId), v.maxLength(MAX_COMBATANTS))), experience: v.optional(awards) });
const turnSchema = v.strictObject({ ...onFight, from: v.nullable(combatantId) });

/** The current fight if it is the one named, else the reason to refuse. */
export function fightOf(state: CampaignState, id: string): Combat | HandlerResult {
  if (state.combat === null) return refuse('noCombat');
  return state.combat.id === id ? state.combat : refuse('staleCombat');
}
export const isFight = (x: Combat | HandlerResult): x is Combat => 'order' in x;

/**
 * `order` with `id` placed by `value`: after every combatant of equal or higher initiative and before those still
 * without one. Without a value it goes last.
 */
export function placed(order: readonly CombatantId[], combatants: Combat['combatants'], id: CombatantId, value: Initiative): CombatantId[] {
  const rest = order.filter((x) => x !== id);
  if (value === null) return [...rest, id];
  const at = rest.findIndex((x) => {
    const other = own(combatants, x)?.initiative ?? null;
    return other === null || other < value;
  });
  return at === -1 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** A combatant as stored, from what the command names. */
function combatantOf(state: CampaignState, packs: RulesPacks, e: Entrant, value: Initiative): Combatant | null {
  const reveal = e.reveal ?? state.campaign.settings.monsterReveal ?? 'name';
  if (e.kind === 'character') {
    const character = own(state.characters, e.character);
    return character ? { kind: 'character', character: e.character, initiative: value, reveal: isNpc(character) ? reveal : 'name' } : null;
  }
  const monster = e.monster === null ? null : monsterEntry(packs, e.monster);
  if (e.monster !== null && monster === null) return null;
  return { kind: 'monster', monster, name: e.name, initiative: value, ac: e.ac, maxHp: e.maxHp, damage: 0, conditions: {}, reveal };
}

const fights = (combat: Combat, character: CharacterId): boolean =>
  Object.values(combat.combatants).some((c) => c.kind === 'character' && c.character === character);

const effectPath = (c: CharacterId, id: string): string[] => ['characters', c, 'effects', id];

/** Each effect of every character, with where it lives. */
const allEffects = (state: CampaignState): { character: CharacterId, id: string, effect: ActiveEffect }[] =>
  Object.values(state.characters).flatMap((c) => Object.entries(c.effects).map(([id, effect]) => ({ character: c.id, id, effect })));

/**
 * Passing the turn from `from`: the round, the turn and the drops of the effects whose end has come. From no turn,
 * round 1 opens on the first of the order and the effects with a duration are anchored, or end if that turn is their end.
 */
function passTurn(state: CampaignState, combat: Combat, from: CombatantId | null): Effect[] | null {
  const first = combat.order[0];
  if (first === undefined) return null;
  if (from === null) {
    const opening: Combat = { ...combat, round: 1, turn: null };
    const anchors = allEffects(state).flatMap(({ character, id, effect }) => {
      if (!effect.duration || effect.ends !== null) return [];
      const ends = anchor(opening, effect.cause, effect.duration);
      const path = effectPath(character, id);
      return ends && hasEnded(ends, opening.round, null, first) ? [drop(path, effect)] : [put(path, { ...effect, ends }, effect)];
    });
    return [set(['combat', 'round'], 1, combat.round), set(['combat', 'turn'], first, null), ...anchors];
  }
  const at = combat.order.indexOf(from);
  const next = combat.order[at + 1] ?? first;
  const round = at + 1 < combat.order.length ? combat.round : combat.round + 1;
  const ended = allEffects(state).flatMap(({ character, id, effect }) => {
    const ends = effect.ends;
    if (ends?.combat !== combat.id) return [];
    return hasEnded(ends, combat.round, from, null) || hasEnded(ends, round, null, next) ? [drop(effectPath(character, id), effect)] : [];
  });
  const roundChange = round === combat.round ? [] : [set(['combat', 'round'], round, combat.round)];
  return [...ended, ...roundChange, set(['combat', 'turn'], next, from)];
}

/** The effects anchored in `combat` end with it if short; the longer ones lose the anchor. Not those of a concentration `closed`. */
function fightEnds(state: CampaignState, combat: Combat, closed: ReadonlySet<string>): Effect[] {
  return allEffects(state).flatMap(({ character, id, effect }) => {
    if (effect.ends?.combat !== combat.id || (effect.concentration !== null && closed.has(effect.concentration))) return [];
    const path = effectPath(character, id);
    return (effect.duration?.rounds ?? 0) <= FIGHT_LENGTH ? [drop(path, effect)] : [put(path, { ...effect, ends: null }, effect)];
  });
}

/** The encounter `combat` came from is concluded, if it is still there. */
function encounterEnds(state: CampaignState, combat: Combat): Effect[] {
  const encounter = combat.encounter === undefined ? null : encounterOf(state, combat.encounter);
  return encounter === null || encounter.concluded ? [] : [put(['world', encounter.id, 'concluded'], true, undefined)];
}

const isEffectPath = (e: Effect): boolean => e.path[0] === 'characters' && e.path[2] === 'effects' && e.path.length === 4;
/** Drops of effects whose end came follow from the fight; they do not count for the scope. */
const consequential = (e: Effect): boolean => isEffectPath(e) && e.op === 'drop';

/** The character of a combatant of the current fight. */
function characterOf(state: CampaignState, combatant: unknown): CharacterId | null {
  if (typeof combatant !== 'string' || state.combat === null) return null;
  const c = own(state.combat.combatants, combatant);
  return c?.kind === 'character' ? c.character : null;
}

const actingFor = (key: 'combatant' | 'from') => (state: CampaignState, args: Args): CharacterId | null => characterOf(state, args[key]);

const removeCombatant: Handler['resolve'] = (state, args) => {
  const a = parseArgs(oneSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  const gone = own(combat.combatants, a.combatant);
  if (!gone) return refuse('noCombatant');
  const alone = combat.order.length === 1;
  const passed = combat.turn !== a.combatant ? [] : alone ? [set(['combat', 'turn'], null, a.combatant)] : (passTurn(state, combat, a.combatant) ?? []);
  return done(
    ...passed,
    set(['combat', 'order'], combat.order.filter((x) => x !== a.combatant), combat.order),
    drop(['combat', 'combatants', a.combatant], gone),
  );
};

const moveCombatant: Handler['resolve'] = (state, args) => {
  const a = parseArgs(moveSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  if (!own(combat.combatants, a.combatant) || a.before === a.combatant || (a.before !== null && !own(combat.combatants, a.before))) return refuse('noCombatant');
  const rest = combat.order.filter((x) => x !== a.combatant);
  const at = a.before === null ? rest.length : rest.indexOf(a.before);
  const order = [...rest.slice(0, at), a.combatant, ...rest.slice(at)];
  return order.join() === combat.order.join() ? done() : done(set(['combat', 'order'], order, combat.order));
};

/** A lower maximum cuts the damage taken to it, in the same fact. */
const setMonster: Handler['resolve'] = (state, args) => {
  const a = parseArgs(setMonsterSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  const c = own(combat.combatants, a.combatant);
  if (c?.kind !== 'monster') return refuse('noCombatant');
  const at = ['combat', 'combatants', a.combatant];
  const changed = (field: 'name' | 'ac' | 'maxHp', value: string | number | null | undefined): Effect[] =>
    value === undefined || value === c[field] ? [] : [set([...at, field], value, c[field])];
  const cut = a.maxHp !== undefined && a.maxHp !== null && c.damage > a.maxHp ? [add([...at, 'damage'], a.maxHp - c.damage)] : [];
  return done(...changed('name', a.name), ...changed('ac', a.ac), ...changed('maxHp', a.maxHp), ...cut);
};

/** Of a monster, or of a character marked `npc`. */
const revealMonster: Handler['resolve'] = (state, args) => {
  const a = parseArgs(revealSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  const c = own(combat.combatants, a.combatant);
  if (!c || revealOf(state.characters, c) === null) return refuse('noCombatant');
  return c.reveal === a.reveal ? done() : done(set(['combat', 'combatants', a.combatant, 'reveal'], a.reveal, c.reveal));
};

/** `nextTurn` and `endMyTurn`: the turn named must be the current one, so a repeated command skips nobody. */
const turn = (characterOnly: boolean): Handler['resolve'] => (state, args) => {
  const a = parseArgs(turnSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  if (combat.turn !== a.from) return refuse('staleTurn');
  if (characterOnly && (a.from === null || own(combat.combatants, a.from)?.kind !== 'character')) return refuse('noCombatant');
  const effects = passTurn(state, combat, a.from);
  return effects ? done(...effects) : refuse('noCombatant');
};

/**
 * Also ends the concentrations of the characters named; one that holds none by now changes nothing. The experience the
 * fight gives comes in the same fact, from the DM alone: the permission to end a fight is not that to give points.
 */
const endCombat: Handler['resolve'] = (state, args, _dice, author) => {
  const a = parseArgs(endSchema, args);
  if (a.experience !== undefined && !author.isDm) return refuse('permission');
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  const closing: Character[] = [];
  for (const id of new Set(a.concentrations ?? [])) {
    const c = own(state.characters, id);
    if (!c) return refuse('noCharacter');
    closing.push(c);
  }
  const given = awardEffects(state, a.experience ?? []);
  if (!Array.isArray(given)) return given;
  const closed = new Set(closing.flatMap((c) => (c.concentration ? [c.concentration.id] : [])));
  return done(...given, ...closing.flatMap((c) => concentrationEnd(state, c)), ...fightEnds(state, combat, closed), ...encounterEnds(state, combat), set(['combat'], null, combat));
};

const combatHandler = (resolve: Handler['resolve'], extra: Partial<Handler> = {}): Handler => ({ category: 'combat', version: 1, resolve, consequential, ...extra });

export function combatHandlers(engine: RulesEngine, packs: RulesPacks): Readonly<Record<string, Handler>> {
  const startCombat: Handler['resolve'] = (state, args) => {
    const a = parseArgs(startSchema, args);
    if (state.combat !== null) return refuse('combatOn');
    if (a.encounter !== undefined && own(state.world, a.encounter) === undefined) return refuse('noEncounter');
    const ids = new Set(a.combatants.map((e) => e.id));
    const characters = a.combatants.flatMap((e) => (e.kind === 'character' ? [e.character] : []));
    if (ids.size !== a.combatants.length || new Set(characters).size !== characters.length) return refuse('invalidArgs');
    const combatants: Record<CombatantId, Combatant> = {};
    for (const e of a.combatants) {
      const c = combatantOf(state, packs, e, null);
      if (!c) return refuse(e.kind === 'character' ? 'noCharacter' : 'unknownContent');
      combatants[e.id] = c;
    }
    const combat: Combat = { id: a.combat, ...(a.encounter === undefined ? {} : { encounter: a.encounter }), round: 0, turn: null, order: a.combatants.map((e) => e.id), combatants, timers: {} };
    return done(set(['combat'], combat, null));
  };

  /** Several monsters come in one fact, in the order named, each placed by the same initiative. */
  const addCombatant: Handler['resolve'] = (state, args) => {
    const a = parseArgs(addSchema, args);
    const combat = fightOf(state, a.combat);
    if (!isFight(combat)) return combat;
    const entrants = 'combatants' in a ? a.combatants : [a.combatant];
    if (new Set(entrants.map((e) => e.id)).size !== entrants.length) return refuse('invalidArgs');
    if (combat.order.length + entrants.length > MAX_COMBATANTS) return refuse('invalidArgs');
    let combatants = combat.combatants;
    let order = combat.order;
    const puts: Effect[] = [];
    for (const e of entrants) {
      if (own(combatants, e.id) || (e.kind === 'character' && fights(combat, e.character))) return refuse('exists');
      const c = combatantOf(state, packs, e, a.initiative);
      if (!c) return refuse(e.kind === 'character' ? 'noCharacter' : 'unknownContent');
      combatants = { ...combatants, [e.id]: c };
      order = placed(order, combatants, e.id, a.initiative);
      puts.push(put(['combat', 'combatants', e.id], c, undefined));
    }
    return done(...puts, set(['combat', 'order'], order, combat.order));
  };

  const setInitiative: Handler['resolve'] = (state, args, dice) => {
    const a = parseArgs(initiativeSchema, args);
    const combat = fightOf(state, a.combat);
    if (!isFight(combat)) return combat;
    const c = own(combat.combatants, a.combatant);
    if (!c) return refuse('noCombatant');
    let value: number;
    const rolls: Roll[] = [];
    if ('value' in a) value = a.value;
    else {
      const character = c.kind === 'character' ? own(state.characters, c.character) : undefined;
      const sheet = character ? sheetOf(engine, packs, character) : null;
      // A character rolls with its sheet's bonus; a monster with the one the DM gives.
      const bonus = c.kind === 'character' ? (sheet?.initiative ?? 0) : (a.roll.bonus ?? 0);
      const rolled = dice.roll(20);
      rolls.push({ expr: '1d20', results: [rolled], source: 'table' });
      value = Math.max(-MAX_INITIATIVE, Math.min(MAX_INITIATIVE, rolled + bonus));
    }
    const combatants = { ...combat.combatants, [a.combatant]: { ...c, initiative: value } };
    const order = placed(combat.order, combatants, a.combatant, value);
    const effects = [
      ...(c.initiative === value ? [] : [set(['combat', 'combatants', a.combatant, 'initiative'], value, c.initiative)]),
      ...(order.join() === combat.order.join() ? [] : [set(['combat', 'order'], order, combat.order)]),
    ];
    return { effects, rolls };
  };

  return {
    startCombat: combatHandler(startCombat),
    addCombatant: combatHandler(addCombatant),
    removeCombatant: combatHandler(removeCombatant),
    setInitiative: combatHandler(setInitiative, { actingFor: actingFor('combatant') }),
    moveCombatant: combatHandler(moveCombatant),
    setMonster: combatHandler(setMonster),
    revealMonster: combatHandler(revealMonster),
    nextTurn: combatHandler(turn(false)),
    endMyTurn: combatHandler(turn(true), { actingFor: actingFor('from') }),
    endCombat: combatHandler(endCombat, { limit: experienceLimit, floor: experienceLowest }),
  };
}
