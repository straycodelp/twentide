// Command pipeline. Pure: state, dice and history are inputs.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { commandKey, verifyCommand } from '../log/command.ts';
import type { Command, CommandKey, Effect, Reason, RuleId } from '../log/types.ts';
import { decidedKey, DECISION_TYPES } from '../log/decision.ts';
import type { ActiveEffect, CampaignState, Category, CharacterId, PermissionValue, PersonId, Scope } from '../state/types.ts';
import { MAX_CARRIED_LENGTH } from '../commands/carried.ts';
import { asRequest, requestsOf } from '../permissions/matrix.ts';
import { keyId } from '../trust/keys.ts';
import { canActAsDm, revocableByDevice } from '../trust/trust.ts';
import { decide, DECIDE_TYPES } from './decide.ts';
import { ArgsError, type Args, type Author, type DropCode, type Handler, type Outcome, type PipelineInput, type Resolution } from './types.ts';

/** Commands one person may have pending, from all their devices, */
export const MAX_PENDING = 100;
/** and how long these may be as JSON: the state holds them whole. */
export const MAX_PENDING_LENGTH = 1024 * 1024;
/** How long a player's command may be as JSON, which the log keeps also when it is refused: the longest text, escaped, fits. */
export const MAX_COMMAND_LENGTH = 64 * 1024;
/** The same of one that brings a character from a file, with room for what is around it. */
export const MAX_IMPORT_LENGTH = MAX_CARRIED_LENGTH + 20 * 1024;
/** The reason of an accepted fact that names a character who must save to keep concentrating, and the DC. */
export const CONCENTRATION = 'concentration';
/** The reason of an accepted fact that broke a rule the table does without. */
export const HOUSE_RULE = 'houseRule';

const reason = (code: string, params?: Reason['params']): Reason => (params ? { code, params } : { code });
const rejected = (reasons: readonly Reason[], extra: Partial<Resolution> = {}): Resolution => ({ status: 'rejected', reasons, effects: [], ...extra });

/**
 * The keys the table must look up before running `command`: its own, the one a decision or an undo names, and,
 * for a decision on a pending undo, the command that undo names.
 */
export function relatedKeys(command: Command, state?: CampaignState): CommandKey[] {
  const target = command.args['command'];
  if (!DECIDE_TYPES.has(command.type) || typeof target !== 'string') return [commandKey(command)];
  const pending = state && Object.hasOwn(state.pending, target) ? state.pending[target]?.command : undefined;
  const undone = pending?.type === 'undo' ? pending.args['command'] : undefined;
  return typeof undone === 'string' ? [commandKey(command), target, undone] : [commandKey(command), target];
}

/** The command whose effects `command` would invert: the one an undo names, or a pending undo that a decision names. */
export function undoTarget(command: Command, state: CampaignState): CommandKey | null {
  const target = command.args['command'];
  if (typeof target !== 'string') return null;
  if (command.type === 'undo') return target;
  const pending = command.type === 'approve' && Object.hasOwn(state.pending, target) ? state.pending[target]?.command : undefined;
  const undone = pending?.type === 'undo' ? pending.args['command'] : undefined;
  return typeof undone === 'string' ? undone : null;
}

/** The author: an admitted, unrevoked device of a member, or a device holding act-as-dm. */
export function authorOf(input: PipelineInput, command: Command): Author | DropCode {
  const id = keyId(command.id.dev);
  if (id === null) return 'signature';
  const entry = input.state.devices[id];
  if (entry?.revoked) return 'revoked';
  const isDm = canActAsDm(input.trust, command.id.dev, input.presented);
  if (!entry && !isDm) return 'device';
  const person = entry?.person ?? input.trust.genesis.body.dm;
  if (!isDm && !input.state.members[person]) return 'member';
  return { person, isDm };
}

/** What was already recorded for `command`, or that its id was used for another. */
function deduplicate(input: PipelineInput): Outcome | null {
  const { command } = input;
  const key = commandKey(command);
  const facts = input.history(key);
  const original = facts.find((f) => f.command && commandKey(f.command) === key);
  if (!original?.command) return null;
  if (canonicalJson(original.command as unknown as Json) !== canonicalJson(command as unknown as Json)) return { kind: 'drop', code: 'idReused' };
  // Answered with the fact that settled it: its own, or the last decision on it; an undo later changes neither.
  const settled = facts.filter((f) => f.command && (commandKey(f.command) === key || (DECISION_TYPES.has(f.command.type) && decidedKey(f.command) === key)));
  return { kind: 'duplicate', fact: settled.at(-1) ?? original };
}

const lengthOf = (command: Command): number => JSON.stringify(command).length;

/** Why `command` is too much to take from its author now; null when it is not. */
function refusedForSize({ state, trust }: PipelineInput, command: Command, author: Author): DropCode | null {
  const length = lengthOf(command);
  if (!author.isDm && length > (command.type === 'importCharacter' ? MAX_IMPORT_LENGTH : MAX_COMMAND_LENGTH)) return 'tooLong';
  // It is never pending, and it is how to make room.
  if (command.type === 'withdraw') return null;
  const personOf = (dev: string): PersonId => state.devices[keyId(dev) ?? '']?.person ?? trust.genesis.body.dm;
  const pending = Object.values(state.pending).filter((p) => personOf(p.command.id.dev) === author.person);
  const total = pending.reduce((sum, p) => sum + lengthOf(p.command), length);
  return pending.length >= MAX_PENDING || total > MAX_PENDING_LENGTH ? 'rateLimited' : null;
}

/** The character whose play an active effect is: its cause, unless it was written by hand. */
function causeOf(effect: Effect): CharacterId | null {
  if (effect.path[0] !== 'characters' || effect.path[2] !== 'effects' || effect.path.length !== 4) return null;
  const value = (effect.op === 'put' ? effect.value : effect.op === 'drop' ? effect.prev : null) as unknown as ActiveEffect | null;
  if (!value || value.source.kind === 'custom' || value.cause === null || !('character' in value.cause)) return null;
  return value.cause.character;
}

function scopeOf(state: CampaignState, person: PersonId, character: CharacterId | null | undefined): Scope {
  if (character === undefined || character === null) return 'table';
  const owner = (Object.hasOwn(state.characters, character) ? state.characters[character]?.owner : null) ?? null;
  if (owner === null) return 'table';
  return owner === person ? 'mine' : 'others';
}

/**
 * The scope of each entity an effect touches. Effects on the fight count as
 * `fighting`'s when a command acts for that character. An active effect is put in its cause's scope, and
 * ended in its cause's or its target's, whichever is the author's. The party's stash is as much the author's as
 * what their own characters carry.
 */
export function scopesOf(state: CampaignState, person: PersonId, effects: readonly Effect[], fighting: CharacterId | null = null): Scope[] {
  return effects.map((effect): Scope => {
    if (effect.path[0] === 'combat') return scopeOf(state, person, fighting);
    if (effect.path[0] === 'stash') return 'mine';
    if (effect.path[0] !== 'characters') return 'table';
    const target = scopeOf(state, person, effect.path[1]);
    const cause = causeOf(effect);
    if (cause === null || (effect.op === 'drop' && target === 'mine')) return target;
    return scopeOf(state, person, cause);
  });
}

const STRICTNESS: Record<PermissionValue, number> = { yes: 0, approval: 1, no: 2 };

/** The author's permission for the effects of a command of `handler`, sent with `args`. */
export function permissionFor(
  input: Pick<PipelineInput, 'state' | 'permission'>,
  author: Author,
  handler: Handler,
  effects: readonly Effect[],
  args: Args,
): PermissionValue {
  if (author.isDm) return 'yes';
  if (handler.category === 'campaign') return 'no';
  const category: Category = handler.categoryOf?.(input.state, effects) ?? handler.category;
  const requests = requestsOf(input.state, author.person, category);
  const counted = handler.consequential ? effects.filter((e) => !handler.consequential?.(e, input.state)) : effects;
  return scopesOf(input.state, author.person, counted, handler.actingFor?.(input.state, args) ?? null)
    .map((scope) => asRequest(requests, category, scope, input.permission(input.state, author.person, category, scope)))
    .reduce<PermissionValue>((a, b) => (STRICTNESS[b] > STRICTNESS[a] ? b : a), 'yes');
}

/** Whether a decision already granted approval and rule exceptions. */
export interface Granted {
  readonly granted: boolean
}

/** Resolves a command from a known author: version, handler, permission, rules. */
export function evaluate(input: PipelineInput, command: Command, author: Author, granted: Granted): Resolution {
  if (DECIDE_TYPES.has(command.type)) return decide(input, command, author, granted);
  return resolveCommand(input, command, author, granted);
}

export type ResolveInput = Pick<PipelineInput, 'state' | 'handlers' | 'permission' | 'rules' | 'dice'>;

/** As `evaluate`, for any command but a decision. Needs no trust or log. */
export function resolveCommand(input: ResolveInput, command: Pick<Command, 'type' | 'v' | 'args'>, author: Author, { granted }: Granted): Resolution {
  const handler = Object.hasOwn(input.handlers, command.type) ? input.handlers[command.type] : undefined;
  if (!handler || command.v > handler.version) return { status: 'pending', reasons: [reason('version')], effects: [] };
  let args: Args = command.args;
  for (let v = command.v; v < handler.version; v++) args = handler.upgrade ? handler.upgrade(v, args) : args;

  let result;
  try {
    result = handler.resolve(input.state, args, input.dice, author, granted);
  } catch (error) {
    if (error instanceof ArgsError) return rejected([reason('invalidArgs')]);
    throw error;
  }
  if ('reject' in result) return rejected(result.reject);
  const effects = [...result.effects, ...(result.follows ?? [])];
  const rolls = result.rolls && result.rolls.length > 0 ? { rolls: result.rolls } : {};

  const permission = permissionFor(input, author, handler, result.effects, args);
  if (permission === 'no') return rejected([reason('permission')]);
  const checked = input.rules(input.state, { type: command.type, args }, effects);
  if (checked.hard.length > 0) return rejected(checked.hard);
  const houseRules = input.state.campaign.houseRules;
  const found: RuleId[] = [...new Set([...(result.broken ?? []), ...checked.broken])];
  const broken = found.filter((rule) => !Object.hasOwn(houseRules, rule));

  const why: Reason[] = [];
  if (permission === 'approval' && !granted) why.push(reason('permission'));
  if (broken.length > 0 && !author.isDm && !granted) why.push(reason('rules'));
  const exceptions = broken.length > 0 ? { exceptions: broken } : {};
  if (why.length > 0) return { status: 'pending', reasons: why, effects: [], ...exceptions };
  const said: Reason[] = [
    ...(result.capped ? [reason('capped')] : []),
    ...(result.saves ?? []).map(({ character, dc }) => reason(CONCENTRATION, { character, dc })),
    ...found.filter((rule) => !broken.includes(rule)).map((rule) => reason(HOUSE_RULE, { rule })),
  ];
  return { status: 'accepted', effects: [...effects, ...(checked.follows ?? [])], ...rolls, ...exceptions, ...(said.length > 0 ? { reasons: said } : {}) };
}

/** The whole pipeline for a command that arrived at the table. */
export function processCommand(input: PipelineInput): Outcome {
  const { command } = input;
  if (!verifyCommand(command)) return { kind: 'drop', code: 'signature' };
  if (command.campaign !== input.state.campaign.id) return { kind: 'drop', code: 'campaign' };
  const author = authorOf(input, command);
  if (typeof author === 'string') return { kind: 'drop', code: author };
  const deduplicated = deduplicate(input);
  if (deduplicated) return deduplicated;
  const tooMuch = refusedForSize(input, command, author);
  if (tooMuch !== null) return { kind: 'drop', code: tooMuch };
  const device = command.args['device'];
  if (command.type === 'revokeDevice' && typeof device === 'string' && !revocableByDevice(input.trust, device, input.presented)) {
    return { kind: 'record', resolution: rejected([reason('holdsGrant')]) };
  }
  return { kind: 'record', resolution: evaluate(input, command, author, { granted: false }) };
}
