// Active effects, concentration and the DM's overrides.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import { kindOf } from '../packs/schema.ts';
import type { Author, Handler } from '../pipeline/types.ts';
import { givenOf, sheetOf } from '../rules/check.ts';
import { isOverrideKey, isWholeCastingKey, keyOn, overrideRange, resolveKey } from '../rules/overrides.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import {
  DAMAGE_TYPES,
  MODIFIER_TARGETS,
  type ActiveEffect,
  type CampaignState,
  type Category,
  type Character,
  type Combat,
  type CreatureRef,
} from '../state/types.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import type { PlayerPacks } from './character.ts';
import { done, drop, own, put, refuse, set } from './effects.ts';
import { optionRules } from './modes.ts';
import { itemInstanceId } from './inventory.ts';

export const MAX_TARGETS = 20;
/** Active effects on one character: each is read at every change of its sheet. */
export const MAX_EFFECTS = 200;
const MAX_CHANGES = 20;
const MAX_ROUNDS = 14_400;
const MAX_MODIFIER = 100;

export const effectId = v.pipe(v.string(), v.regex(/^eff_[A-Za-z0-9_-]{4,40}$/));
export const concentrationId = v.pipe(v.string(), v.regex(/^con_[A-Za-z0-9_-]{4,40}$/));
const die = v.picklist([4, 6, 8, 10, 12]);
const sign = v.picklist([1, -1]);
const rollKinds = v.pipe(v.array(v.picklist(['attack', 'save', 'check'])), v.minLength(1), v.maxLength(3));
export const integer = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));

const change = v.variant('kind', [
  v.strictObject({ kind: v.literal('modifier'), target: v.picklist(MODIFIER_TARGETS), value: integer(-MAX_MODIFIER, MAX_MODIFIER) }),
  v.strictObject({ kind: v.literal('defense'), defense: v.picklist(['resistance', 'immunity', 'vulnerability']), damage: v.picklist(DAMAGE_TYPES) }),
  v.strictObject({ kind: v.literal('die'), die, sign, on: rollKinds }),
]);

export const effectSource = v.variant('kind', [
  v.strictObject({ kind: v.literal('entry'), entry: contentId, level: v.optional(integer(1, 9)), instance: v.optional(itemInstanceId) }),
  v.strictObject({ kind: v.literal('die'), entry: contentId, die, sign, on: rollKinds, spent: v.boolean() }),
  v.strictObject({
    kind: v.literal('custom'),
    name: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
    note: v.pipe(v.string(), v.maxLength(500)),
    changes: v.pipe(v.array(change), v.maxLength(MAX_CHANGES)),
  }),
]);

const cause = v.nullable(
  v.union([v.strictObject({ character: characterId }), v.strictObject({ combatant: v.pipe(v.string(), v.minLength(1), v.maxLength(100)) })]),
);

export const durationSchema = v.nullable(v.strictObject({ rounds: integer(1, MAX_ROUNDS), at: v.picklist(['start', 'end']) }));
export const lastsSchema = v.picklist(['shortRest', 'longRest', 'removed']);

const addSchema = v.strictObject({
  targets: v.record(characterId, effectId),
  effect: v.strictObject({
    source: effectSource,
    cause,
    concentration: v.boolean(),
    duration: durationSchema,
    lasts: lastsSchema,
  }),
  combat: v.nullable(v.pipe(v.string(), v.maxLength(100))),
});

/** Why a value was corrected or forced, shown in the history and beside the value. */
export const correctionNote = v.optional(v.pipe(v.string(), v.maxLength(500)));

const overrideSchema = v.strictObject({
  character: characterId,
  key: v.pipe(v.string(), v.maxLength(220)),
  value: v.nullable(v.pipe(v.number(), v.integer())),
  note: correctionNote,
});

const endSchema = v.union([v.strictObject({ character: characterId, effect: effectId }), v.strictObject({ group: effectId })]);

export const isEffectPath = (e: Effect): boolean => e.path[0] === 'characters' && e.path[2] === 'effects' && e.path.length === 4;

const effectIn = (e: Effect): ActiveEffect | null => {
  if (!isEffectPath(e)) return null;
  const value = e.op === 'put' ? e.value : e.op === 'drop' ? e.prev : null;
  return value as unknown as ActiveEffect | null;
};

/** Effects written by hand, and ending one the DM added, are overrides; the rest is play, ending a mode included. */
function effectCategory(state: CampaignState, effects: readonly Effect[]): Category {
  const forced = effects.some((e) => {
    const effect = effectIn(e);
    if (!effect) return false;
    if (effect.source.kind === 'custom') return true;
    if (effect.source.kind === 'entry' && kindOf(effect.source.entry) === 'option') return false;
    return e.op === 'drop' && state.members[effect.addedBy]?.role === 'dm';
  });
  return forced ? 'override' : 'play';
}

/** The drops of every effect held by the concentration `id`, on every character. */
export function concentrationDrops(state: CampaignState, id: string): Effect[] {
  return Object.values(state.characters).flatMap((c) =>
    Object.entries(c.effects).flatMap(([eid, e]) => (e.concentration === id ? [drop(['characters', c.id, 'effects', eid], e)] : [])),
  );
}

/** What ends the concentration of `c`, with the effects it holds; nothing when there is none. */
export function concentrationEnd(state: CampaignState, c: Character): Effect[] {
  return c.concentration ? [...concentrationDrops(state, c.concentration.id), set(['characters', c.id, 'concentration'], null, c.concentration)] : [];
}

/** The drops of the effects of `c` that a rest of `kind` ends. */
export function restDrops(c: Character, kind: 'shortRest' | 'longRest'): Effect[] {
  const ends = kind === 'shortRest' ? ['shortRest'] : ['shortRest', 'longRest'];
  return Object.entries(c.effects).flatMap(([id, e]) => (ends.includes(e.lasts) ? [drop(['characters', c.id, 'effects', id], e)] : []));
}

/**
 * Where a duration ends in a fight: at the turn of the cause if it fights, else at the current one, that many of its turns
 * on. A turn of the cause still to come in this round is the first of them; with no turn on yet, all are to come.
 */
export function anchor(combat: Combat, by: CreatureRef | null, duration: NonNullable<ActiveEffect['duration']>): ActiveEffect['ends'] {
  const fighting = by && 'character' in by ? Object.keys(combat.combatants).find((id) => {
    const x = combat.combatants[id];
    return x?.kind === 'character' && x.character === by.character;
  }) : by && Object.hasOwn(combat.combatants, by.combatant) ? by.combatant : undefined;
  const turn = fighting ?? combat.turn ?? combat.order[0];
  if (turn === undefined) return null;
  const toCome = fighting !== undefined && (combat.turn === null || combat.order.indexOf(turn) > combat.order.indexOf(combat.turn));
  return { combat: combat.id, round: combat.round + duration.rounds - (toCome ? 1 : 0), turn, at: duration.at };
}

/** Whether an effect's end has come as the turn passes from `leaving` to `reaching` in `round`. */
export function hasEnded(ends: NonNullable<ActiveEffect['ends']>, round: number, leaving: string | null, reaching: string | null): boolean {
  if (round > ends.round) return true;
  if (round < ends.round) return false;
  return ends.at === 'start' ? reaching === ends.turn : leaving === ends.turn;
}

/** A content id the author may name: any kind, through aliases, and for a player only the packs they have. */
function visible(packs: RulesPacks, players: PlayerPacks, by: Author, id: string): string | null {
  const live = packs.resolve(id);
  if (live === null) return null;
  return by.isDm || !players || players.has(live.slice(0, live.indexOf(':'))) ? live : null;
}

const isFull = (c: Character): boolean => Object.keys(c.effects).length >= MAX_EFFECTS;

export interface Placed {
  readonly targets: Readonly<Record<string, string>>
  readonly duration: ActiveEffect['duration']
  readonly lasts: ActiveEffect['lasts']
}

/**
 * The effect of `from` put by `causer` on each target, or the reason it cannot be. `given`: the causer's numbers, kept on
 * the others. `ends`: an end it already has.
 */
export function placed(
  state: CampaignState,
  causer: Character,
  by: Author,
  from: ActiveEffect['source'],
  effect: Placed,
  concentration: string | null,
  given: Pick<ActiveEffect, 'given'>,
  ends?: ActiveEffect['ends'],
): Effect[] | string {
  const targets = Object.entries(effect.targets).toSorted(([x], [y]) => (x < y ? -1 : 1));
  if (targets.length === 0 || targets.length > MAX_TARGETS || new Set(targets.map(([, id]) => id)).size !== targets.length) return 'invalidArgs';
  const ref = { character: causer.id };
  const anchored = state.combat?.turn && effect.duration ? anchor(state.combat, ref, effect.duration) : null;
  const value: ActiveEffect = {
    source: from,
    cause: ref,
    addedBy: by.person,
    group: targets[0]?.[1] ?? '',
    concentration,
    duration: effect.duration,
    ends: ends === undefined ? anchored : ends,
    lasts: effect.lasts,
  };
  const effects: Effect[] = [];
  for (const [character, id] of targets) {
    const target = own(state.characters, character);
    if (!target) return 'noCharacter';
    if (own(target.effects, id)) return 'exists';
    if (isFull(target)) return 'tooManyEffects';
    effects.push(put(['characters', character, 'effects', id], character === causer.id ? value : { ...value, ...given }, undefined));
  }
  return effects;
}

const consequential = (e: Effect): boolean => isEffectPath(e) && e.op === 'drop';

const endEffect: Handler['resolve'] = (state, args) => {
  const a = parseArgs(endSchema, args);
  const drops =
    'group' in a
      ? Object.values(state.characters).flatMap((c) =>
          Object.entries(c.effects).flatMap(([id, e]) => (e.group === a.group ? [drop(['characters', c.id, 'effects', id], e)] : [])),
        )
      : (() => {
          const e = own(own(state.characters, a.character)?.effects ?? {}, a.effect);
          return e ? [drop(['characters', a.character, 'effects', a.effect], e)] : [];
        })();
  return drops.length > 0 ? done(...drops) : refuse('noEffect');
};

const useEffectDie: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, effect: effectId }), args);
  const e = own(own(state.characters, a.character)?.effects ?? {}, a.effect);
  if (!e) return refuse('noEffect');
  if (e.source.kind !== 'die' || !e.source.spent) return refuse('notSpent');
  return done(drop(['characters', a.character, 'effects', a.effect], e));
};

const endConcentration: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId }), args);
  const c = own(state.characters, a.character);
  if (!c) return refuse('noCharacter');
  return done(...concentrationEnd(state, c));
};

const play = (resolve: Handler['resolve'], extra: Partial<Handler> = {}): Handler => ({ category: 'play', version: 1, resolve, ...extra });

export function activeHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const addEffect: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(addSchema, args);
    const targets = Object.entries(a.targets).toSorted(([x], [y]) => (x < y ? -1 : 1));
    const ids = new Set(targets.map(([, id]) => id));
    if (targets.length === 0 || targets.length > MAX_TARGETS || ids.size !== targets.length) return refuse('invalidArgs');
    const { effect } = a;

    let src = effect.source;
    if (src.kind !== 'custom') {
      const live = visible(packs, players, by, src.entry);
      if (live === null) return refuse('unknownContent');
      src = { ...src, entry: live };
    }
    if (src.kind === 'entry' && src.instance !== undefined) {
      const [only] = targets;
      if (targets.length !== 1 || !only || !own(own(state.characters, only[0])?.inventory ?? {}, src.instance)) return refuse('noItem');
    }

    const causedBy = effect.cause;
    if (causedBy && 'character' in causedBy && !own(state.characters, causedBy.character)) return refuse('noCharacter');
    // A player names as cause only a character of their own: a spell cast by someone else is entered by its caster.
    if (!by.isDm && (causedBy === null || !('character' in causedBy) || own(state.characters, causedBy.character)?.owner !== by.person)) return refuse('permission');

    let concentration: string | null = null;
    if (effect.concentration) {
      const caster = causedBy && 'character' in causedBy ? own(state.characters, causedBy.character) : undefined;
      const held = caster?.concentration;
      if (src.kind === 'custom' || !held || packs.resolve(held.spell) !== src.entry) return refuse('notConcentrating');
      concentration = held.id;
    }

    const combat = state.combat;
    if (a.combat !== null && combat?.id !== a.combat) return refuse('staleCombat');
    // While initiative is rolled no turn is on: the first turn anchors it.
    const ends = combat?.turn && effect.duration ? anchor(combat, causedBy, effect.duration) : null;
    const group = targets[0]?.[1] ?? '';
    const value: ActiveEffect = { source: src, cause: causedBy, addedBy: by.person, group, concentration, duration: effect.duration, ends, lasts: effect.lasts };

    const causer = causedBy && 'character' in causedBy ? own(state.characters, causedBy.character) : undefined;
    const sheet = causer && src.kind === 'entry' && packs.optionOf(src.entry) !== null ? sheetOf(engine, packs, causer) : null;
    const broken = causer && sheet && src.kind === 'entry' ? optionRules(state, packs, causer, sheet, src.entry) : [];

    const given = src.kind === 'entry' ? givenOf(engine, packs, src.entry, causer ?? null) : {};

    const effects: Effect[] = [];
    for (const [character, id] of targets) {
      const c = own(state.characters, character);
      if (!c) return refuse('noCharacter');
      if (own(c.effects, id)) return refuse('exists');
      if (isFull(c)) return refuse('tooManyEffects');
      effects.push(put(['characters', character, 'effects', id], character === causer?.id ? value : { ...value, ...given }, undefined));
    }
    return { effects, broken };
  };

  const setOverride: Handler['resolve'] = (state, args) => {
    const a = parseArgs(overrideSchema, args);
    if (!isOverrideKey(a.key)) return refuse('invalidArgs');
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const counters = a.key.startsWith('resource.') ? (sheetOf(engine, packs, c)?.resources ?? []) : [];
    const keyFor = (k: string): string => keyOn(resolveKey(k, packs), counters);
    const key = keyFor(a.key);
    const path = ['characters', c.id, 'overrides', key];
    const before = own(c.overrides, key);
    // Keys stored under an id since retired by an alias force the same number: they go with this change.
    const aliased = Object.entries(c.overrides).flatMap(([k, o]) => (k !== key && keyFor(k) === key ? [drop(['characters', c.id, 'overrides', k], o)] : []));
    if (a.value === null) return done(...aliased, ...(before ? [drop(path, before)] : []));
    if (isWholeCastingKey(key)) return refuse('invalidArgs');
    const range = overrideRange(key);
    if (a.value < range.min || a.value > range.max) return refuse('invalidArgs');
    // What the derivation gives without active effects, read through the override itself.
    const probe = sheetOf(engine, packs, { ...c, overrides: { ...c.overrides, [key]: { value: a.value, computed: 0 } } });
    const computed = probe?.overridden[key]?.computed;
    if (computed === undefined) return refuse('noSuchValue');
    return done(...aliased, put(path, { value: a.value, computed, ...(a.note ? { note: a.note } : {}) }, before));
  };

  const startConcentration: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(v.strictObject({ character: characterId, spell: contentId, id: concentrationId }), args);
    const spell = visible(packs, players, by, a.spell);
    if (spell === null || !spell.includes(':spell/')) return refuse('unknownContent');
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    if (c.concentration?.id === a.id) return refuse('exists');
    const ended = c.concentration ? concentrationDrops(state, c.concentration.id) : [];
    return done(...ended, set(['characters', c.id, 'concentration'], { spell, id: a.id }, c.concentration));
  };

  return {
    addEffect: play(addEffect, { categoryOf: effectCategory }),
    endEffect: play(endEffect, { categoryOf: effectCategory }),
    useEffectDie: play(useEffectDie),
    setOverride: { category: 'override', version: 1, resolve: setOverride },
    startConcentration: play(startConcentration, { consequential }),
    endConcentration: play(endConcentration, { consequential }),
  };
}
