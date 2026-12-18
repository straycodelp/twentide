// The initiative order and its turns; the ends of effects that turns bring.
import * as v from 'valibot';
import type { Effect, Roll } from '../log/types.ts';
import type { Args, Handler, HandlerResult } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { encounterOf } from '../state/encounters.ts';
import type { ActiveEffect, CampaignState, CharacterId, Combat, Combatant, CombatantId, Initiative } from '../state/types.ts';
import { anchor, hasEnded } from './active.ts';
import { characterId, contentId, name, parseArgs } from './args.ts';
import { encounterId, monsterEntry } from './encounters.ts';
import { done, drop, own, put, refuse, set } from './effects.ts';

const MAX_COMBATANTS = 60;
const MAX_INITIATIVE = 99;
const MAX_BONUS = 50;
/** An effect of this many rounds or fewer ends with the fight. */
const FIGHT_LENGTH = 10;

const combatId = v.pipe(v.string(), v.regex(/^cmb_[A-Za-z0-9_-]{4,40}$/));
const combatantId = v.pipe(v.string(), v.regex(/^cbt_[A-Za-z0-9_-]{4,40}$/));
const initiative = v.pipe(v.number(), v.integer(), v.minValue(-MAX_INITIATIVE), v.maxValue(MAX_INITIATIVE));

const entrant = v.variant('kind', [
  v.strictObject({ kind: v.literal('character'), id: combatantId, character: characterId }),
  v.strictObject({ kind: v.literal('monster'), id: combatantId, name, monster: v.nullable(contentId), reveal: v.picklist(['hidden', 'name']) }),
]);
type Entrant = v.InferOutput<typeof entrant>;

const onFight = { combat: combatId };
const startSchema = v.strictObject({ ...onFight, encounter: v.optional(encounterId), combatants: v.pipe(v.array(entrant), v.maxLength(MAX_COMBATANTS)) });
const addSchema = v.strictObject({ ...onFight, combatant: entrant, initiative: v.nullable(initiative) });
const oneSchema = v.strictObject({ ...onFight, combatant: combatantId });
const initiativeSchema = v.union([
  v.strictObject({ ...onFight, combatant: combatantId, value: initiative }),
  v.strictObject({ ...onFight, combatant: combatantId, roll: v.strictObject({ bonus: v.optional(v.pipe(v.number(), v.integer(), v.minValue(-MAX_BONUS), v.maxValue(MAX_BONUS))) }) }),
]);
const moveSchema = v.strictObject({ ...onFight, combatant: combatantId, before: v.nullable(combatantId) });
const revealSchema = v.strictObject({ ...onFight, combatant: combatantId, reveal: v.picklist(['hidden', 'name']) });
const turnSchema = v.strictObject({ ...onFight, from: v.nullable(combatantId) });

/** The current fight if it is the one named, else the reason to refuse. */
function fightOf(state: CampaignState, id: string): Combat | HandlerResult {
  if (state.combat === null) return refuse('noCombat');
  return state.combat.id === id ? state.combat : refuse('staleCombat');
}
const isFight = (x: Combat | HandlerResult): x is Combat => 'order' in x;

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
  if (e.kind === 'character') return own(state.characters, e.character) ? { kind: 'character', character: e.character, initiative: value } : null;
  const monster = e.monster === null ? null : monsterEntry(packs, e.monster);
  if (e.monster !== null && monster === null) return null;
  return { kind: 'monster', monster, name: e.name, initiative: value, damage: 0, conditions: {}, reveal: e.reveal };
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
    const opened: Combat = { ...combat, round: 1, turn: first };
    const anchors = allEffects(state).flatMap(({ character, id, effect }) =>
      effect.duration && effect.ends === null ? [put(effectPath(character, id), { ...effect, ends: anchor(opened, effect.cause, effect.duration) }, effect)] : [],
    );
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

/** The effects anchored in `combat` end with it if short; the longer ones lose the anchor. */
function fightEnds(state: CampaignState, combat: Combat): Effect[] {
  return allEffects(state).flatMap(({ character, id, effect }) => {
    if (effect.ends?.combat !== combat.id) return [];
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

const revealMonster: Handler['resolve'] = (state, args) => {
  const a = parseArgs(revealSchema, args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  const c = own(combat.combatants, a.combatant);
  if (c?.kind !== 'monster') return refuse('noCombatant');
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

const endCombat: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject(onFight), args);
  const combat = fightOf(state, a.combat);
  if (!isFight(combat)) return combat;
  return done(...fightEnds(state, combat), ...encounterEnds(state, combat), set(['combat'], null, combat));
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

  const addCombatant: Handler['resolve'] = (state, args) => {
    const a = parseArgs(addSchema, args);
    const combat = fightOf(state, a.combat);
    if (!isFight(combat)) return combat;
    const e = a.combatant;
    if (own(combat.combatants, e.id) || (e.kind === 'character' && fights(combat, e.character))) return refuse('exists');
    if (combat.order.length >= MAX_COMBATANTS) return refuse('invalidArgs');
    const c = combatantOf(state, packs, e, a.initiative);
    if (!c) return refuse(e.kind === 'character' ? 'noCharacter' : 'unknownContent');
    const combatants = { ...combat.combatants, [e.id]: c };
    return done(put(['combat', 'combatants', e.id], c, undefined), set(['combat', 'order'], placed(combat.order, combatants, e.id, a.initiative), combat.order));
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
    revealMonster: combatHandler(revealMonster),
    nextTurn: combatHandler(turn(false)),
    endMyTurn: combatHandler(turn(true), { actingFor: actingFor('from') }),
    endCombat: combatHandler(endCombat),
  };
}
