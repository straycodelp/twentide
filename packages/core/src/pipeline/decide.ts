// approve, deny, withdraw and undo.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { commandKey } from '../log/command.ts';
import { decidedKey } from '../log/decision.ts';
import { applyEffects, invertEffects } from '../log/effects.ts';
import type { Command, Effect, Fact, Path, Reason } from '../log/types.ts';
import { STATE_SCHEMA_VERSION } from '../state/migrations.ts';
import type { ActiveEffect, CampaignState } from '../state/types.ts';
import { authorOf, evaluate, permissionFor, type Granted } from './pipeline.ts';
import type { Author, Handler, PipelineInput, Resolution } from './types.ts';

export const DECIDE_TYPES: ReadonlySet<string> = new Set(['approve', 'deny', 'withdraw', 'undo']);

/** Commands no undo takes back: a revoked key never comes back, nor a removed member's devices. */
export const FINAL_TYPES: ReadonlySet<string> = new Set(['createCampaign', 'revokeDevice', 'removeMember', 'setPacks']);

const no = (code: string, extra: Partial<Resolution> = {}): Resolution => ({ status: 'rejected', reasons: [{ code }], effects: [], ...extra });

export function decide(input: PipelineInput, command: Command, author: Author, granted: Granted): Resolution {
  const target = command.args['command'];
  if (typeof target !== 'string') return no('invalidArgs');
  switch (command.type) {
    case 'approve':
      return approve(input, command, author, target);
    case 'deny':
      return close(input, target, author.isDm, denyReason(command));
    case 'withdraw':
      return close(input, target, input.state.pending[target] !== undefined && authorPerson(input, target) === author.person, {
        code: 'withdrawn',
      });
    default:
      return undo(input, author, target, granted);
  }
}

function denyReason(command: Command): Reason {
  const text = command.args['reason'];
  return typeof text === 'string' && text !== '' ? { code: 'denied', params: { text } } : { code: 'denied' };
}

/** The person who signed the pending command `key`, as the state knows them now. */
function authorPerson(input: PipelineInput, key: string): string | null {
  const pending = input.state.pending[key];
  if (!pending) return null;
  const author = authorOf(input, pending.command);
  return typeof author === 'string' ? null : author.person;
}

function close(input: PipelineInput, target: string, allowed: boolean, why: Reason): Resolution {
  if (!allowed) return no('permission');
  if (!input.state.pending[target]) return no('notPending');
  return { status: 'rejected', reasons: [why], effects: [], resolves: target };
}

function approve(input: PipelineInput, command: Command, author: Author, target: string): Resolution {
  if (!author.isDm) return no('permission');
  const pending = input.state.pending[target];
  if (!pending) return no('notPending');
  const amend = command.args['amend'];
  if (amend !== undefined && (amend === null || typeof amend !== 'object' || Array.isArray(amend))) return no('invalidArgs');
  const inner: Command = amend ? { ...pending.command, args: amend as Record<string, unknown> } : pending.command;
  const amended = amend ? { amended: amend as Record<string, Json> } : {};

  // The author is checked again; deduplication does not apply to the decided command.
  const innerAuthor = authorOf(input, inner);
  if (typeof innerAuthor === 'string') return no(innerAuthor, { resolves: target, ...amended });
  const result = evaluate(input, inner, innerAuthor, { granted: true });
  if (result.status === 'pending') return no('version', { resolves: target, ...amended });
  const houseRule = command.args['houseRule'] === true && result.status === 'accepted' ? houseRuleEffects(input.state, result) : [];
  // An approved undo resolves the command it undoes, so a second undo of that command finds it.
  const resolves = inner.type === 'undo' ? (result.resolves ?? target) : target;
  return { ...result, effects: [...result.effects, ...houseRule], resolves, ...amended };
}

function houseRuleEffects(state: CampaignState, result: Resolution): Effect[] {
  return (result.exceptions ?? [])
    .filter((rule) => !Object.hasOwn(state.campaign.houseRules, rule))
    .map((rule) => ({ op: 'put', path: ['campaign', 'houseRules', rule], value: true, prev: null }));
}

const keyOf = (fact: Fact): string | null => (fact.command ? commandKey(fact.command) : null);

/** The fact that applied effects for `target`: its own, or the decision that approved it. */
function appliedFact(facts: readonly Fact[], target: string): Fact | undefined {
  return facts.findLast(
    (f) => f.status === 'accepted' && f.effects.length > 0 && (keyOf(f) === target || (f.command?.type === 'approve' && decidedKey(f.command) === target)),
  );
}

/** An accepted undo of `target`: direct, or an undo of it that the DM approved. */
export const isUndoOf = (f: Fact, target: string): boolean =>
  f.resolves === target &&
  f.status === 'accepted' &&
  (f.command?.type === 'undo' || (f.command?.type === 'approve' && decidedKey(f.command) !== target));

function valueAt(state: CampaignState, path: Path): unknown {
  let node: unknown = state;
  for (const segment of path) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, segment)) return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return node;
}

const same = (a: unknown, b: unknown): boolean => a !== undefined && canonicalJson(a as Json) === canonicalJson(b as Json);

/** The giver's numbers on an effect follow the giver: an undo works them out again rather than putting old ones back. */
const isGiven = ({ path }: Effect): boolean => path.length === 5 && path[0] === 'characters' && path[2] === 'effects' && path[4] === 'given';

const bare = (value: unknown): unknown => ({ ...(value as object), given: null });

/** An active effect as it is now, when it is `prev` with other numbers of its giver; else null. */
function sameButGiven(path: Path, current: unknown, prev: unknown): Json | null {
  if (path.length !== 4 || path[0] !== 'characters' || path[2] !== 'effects' || current === null || typeof current !== 'object') return null;
  return same(bare(current), bare(prev)) ? (current as Json) : null;
}

type Limit = NonNullable<Handler['limit']>;
type Floor = NonNullable<Handler['floor']>;
const noLimit: Limit = () => null;
const zero: Floor = () => 0;

/** `by` kept within the counter's floor and limit; a counter already past either is not moved further past it. */
function within(now: number, by: number, limit: number | null, floor: number): number {
  if (by < 0 && now + by < floor) return Math.min(0, floor - now);
  if (limit !== null && by > 0 && now + by > limit) return Math.max(0, limit - now);
  return by;
}

/**
 * The first use of a counter puts its record; once more uses followed, the undo moves the counters that record began
 * with instead of dropping it. Null for anything else.
 */
function firstUse(effect: Extract<Effect, { op: 'drop' }>, current: unknown): { path: Path, by: number, now: number }[] | null {
  const { path, prev } = effect;
  if (path.length !== 4 || path[0] !== 'characters' || path[2] !== 'resources') return null;
  if (current === null || typeof current !== 'object' || same(current, prev)) return null;
  const now = current as Record<string, unknown>;
  return Object.entries(prev as Record<string, number>).flatMap(([field, n]) =>
    n === 0 ? [] : [{ path: [...path, field], by: -n, now: typeof now[field] === 'number' ? now[field] : 0 }],
  );
}

/**
 * The inverse of `effects` against the current state: counters capped at their floor and their limit; a value changed
 * since is `superseded`.
 */
function inverseNow(state: CampaignState, effects: readonly Effect[], limit: Limit, floor: Floor): { effects: Effect[], capped: boolean, skipped: number } | 'superseded' {
  let capped = false;
  let skipped = 0;
  const out: Effect[] = [];
  for (const effect of invertEffects(effects)) {
    if (insideGone(state, effect.path)) {
      skipped += 1;
      continue;
    }
    const current = valueAt(state, effect.path);
    if (effect.op === 'add') {
      const now = typeof current === 'number' ? current : 0;
      const by = within(now, effect.by, limit(state, effect.path), floor(state, effect.path));
      if (by !== effect.by) capped = true;
      if (by !== 0) out.push({ ...effect, by });
      continue;
    }
    const uses = effect.op === 'drop' ? firstUse(effect, current) : null;
    if (uses) {
      for (const move of uses) {
        const by = within(move.now, move.by, limit(state, move.path), floor(state, move.path));
        if (by !== move.by) capped = true;
        if (by !== 0) out.push({ op: 'add', path: move.path, by });
      }
      continue;
    }
    const live = effect.op === 'drop' ? sameButGiven(effect.path, current, effect.prev) : null;
    if (effect.op === 'drop' && live !== null) {
      out.push({ ...effect, prev: live });
      continue;
    }
    const expected = effect.op === 'put' && effect.prev === null ? undefined : effect.prev;
    if (expected === undefined ? current !== undefined : !same(current, expected)) return 'superseded';
    out.push(effect);
  }
  return { effects: out, capped, skipped };
}

/** A change inside a combatant that is no longer in the fight: removed, or its fight ended. */
function insideGone(state: CampaignState, path: Path): boolean {
  if (path[0] !== 'combat' || path[1] !== 'combatants' || path.length < 4) return false;
  return state.combat === null || !Object.hasOwn(state.combat.combatants, path[2] ?? '');
}

/**
 * The inverse without the effects it would put back on a concentration that no longer holds them: the caster
 * stopped concentrating, or concentrates on another casting.
 */
function heldOnly(state: CampaignState, effects: readonly Effect[]): { effects: Effect[], capped: boolean } {
  const next = applyEffects(state as unknown as Record<string, unknown>, effects) as unknown as CampaignState;
  const orphan = (e: Effect): boolean => {
    if (e.op !== 'put' || e.path[0] !== 'characters' || e.path[2] !== 'effects' || e.path.length !== 4) return false;
    const effect = e.value as unknown as ActiveEffect;
    if (effect.concentration === null || effect.cause === null || !('character' in effect.cause)) return false;
    const caster = Object.hasOwn(next.characters, effect.cause.character) ? next.characters[effect.cause.character] : undefined;
    return caster?.concentration?.id !== effect.concentration;
  };
  const kept = effects.filter((e) => !orphan(e));
  return { effects: kept, capped: kept.length !== effects.length };
}

function undo(input: PipelineInput, author: Author, target: string, { granted }: Granted): Resolution {
  const facts = input.history(target);
  const applied = appliedFact(facts, target);
  if (!applied) return no('notApplied');
  const undone = facts.some((f) => isUndoOf(f, target));
  if (undone) return no('alreadyUndone');
  const original = facts.find((f) => keyOf(f) === target)?.command;
  if (!original) return no('notApplied');
  if (FINAL_TYPES.has(original.type)) return no('final');
  if (applied.sv !== STATE_SCHEMA_VERSION) throw new Error(`the fact that applied ${target} was not converted`);

  const handler = Object.hasOwn(input.handlers, original.type) ? input.handlers[original.type] : undefined;
  const inverse = inverseNow(input.state, applied.effects.filter((e) => !isGiven(e)), handler?.limit ?? noLimit, handler?.floor ?? zero);
  if (inverse === 'superseded') return no('superseded');
  // Nothing left to undo: every target is gone.
  if (inverse.skipped > 0 && inverse.effects.length === 0) return no('superseded');
  const held = heldOnly(input.state, inverse.effects);
  const reasons = [
    ...(inverse.capped || held.capped ? [{ code: 'capped' }] : []),
    ...(inverse.skipped > 0 ? [{ code: 'skipped' }] : []),
  ];
  const { follows = [] } = input.rules(input.state, { type: 'undo', args: original.args }, held.effects);
  const resolution: Resolution = { status: 'accepted', effects: [...held.effects, ...follows], resolves: target, ...(reasons.length > 0 ? { reasons } : {}) };
  if (author.isDm) return resolution;

  // The original command's permission, applied to the inverse effects.
  const originalAuthor = authorOf(input, original);
  if (typeof originalAuthor === 'string' || originalAuthor.person !== author.person) return no('permission');
  if (!handler || handler.category === 'campaign') return no('permission');
  const permission = permissionFor(input, author, handler, held.effects, original.args);
  if (permission === 'no') return no('permission');
  if (permission === 'approval' && !granted) return { status: 'pending', reasons: [{ code: 'permission' }], effects: [] };
  return resolution;
}
