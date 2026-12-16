// Command pipeline. Pure: state, dice and history are inputs.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { commandKey, verifyCommand } from '../log/command.ts';
import type { Command, CommandKey, Effect, Reason, RuleId } from '../log/types.ts';
import { decidedKey, DECISION_TYPES } from '../log/decision.ts';
import { dedupKey } from '../state/apply.ts';
import { isRecorded } from '../state/dedup.ts';
import type { CampaignState, Category, PermissionValue, PersonId, Scope } from '../state/types.ts';
import { keyId } from '../trust/keys.ts';
import { canActAsDm, revocableByDevice } from '../trust/trust.ts';
import { decide, DECIDE_TYPES } from './decide.ts';
import { ArgsError, type Args, type Author, type DropCode, type Outcome, type PipelineInput, type Resolution } from './types.ts';

/** How far past the highest recorded counter a device may jump. */
export const COUNTER_WINDOW = 2_000_000;
export const MAX_PENDING_PER_DEVICE = 100;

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

function deduplicate(input: PipelineInput): Outcome | null {
  const { command, state } = input;
  const device = dedupKey(command.id.dev);
  const mark = state.dedup[device] ?? [];
  if (isRecorded(mark, command.id.n)) {
    const key = commandKey(command);
    const facts = input.history(key);
    const original = facts.find((f) => f.command && commandKey(f.command) === key);
    if (original?.command && canonicalJson(original.command as unknown as Json) !== canonicalJson(command as unknown as Json)) {
      return { kind: 'drop', code: 'counterReused' };
    }
    // Answered with the fact that settled it: its own, or the last decision on it; an undo later changes neither.
    const settled = facts.filter((f) => f.command && (commandKey(f.command) === key || (DECISION_TYPES.has(f.command.type) && decidedKey(f.command) === key)));
    return { kind: 'duplicate', fact: settled.at(-1) ?? null };
  }
  const highest = mark.at(-1)?.[1] ?? 0;
  if (command.id.n > highest + COUNTER_WINDOW) return { kind: 'drop', code: 'counterRange' };
  const pending = Object.values(state.pending).filter((p) => dedupKey(p.command.id.dev) === device).length;
  if (pending >= MAX_PENDING_PER_DEVICE) return { kind: 'drop', code: 'rateLimited' };
  return null;
}

/** The scope of each entity an effect touches. */
export function scopesOf(state: CampaignState, person: PersonId, effects: readonly Effect[]): Scope[] {
  return effects.map((effect): Scope => {
    if (effect.path[0] !== 'characters' || effect.path.length < 2) return 'table';
    const owner = state.characters[effect.path[1] as string]?.owner ?? null;
    if (owner === null) return 'table';
    return owner === person ? 'mine' : 'others';
  });
}

const STRICTNESS: Record<PermissionValue, number> = { yes: 0, approval: 1, no: 2 };

export function permissionFor(input: Pick<PipelineInput, 'state' | 'permission'>, author: Author, category: Category | 'campaign', effects: readonly Effect[]): PermissionValue {
  if (author.isDm) return 'yes';
  if (category === 'campaign') return 'no';
  return scopesOf(input.state, author.person, effects)
    .map((scope) => input.permission(input.state, author.person, category, scope))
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
  const handler = input.handlers[command.type];
  if (!handler || command.v > handler.version) return { status: 'pending', reasons: [reason('version')], effects: [] };
  let args: Args = command.args;
  for (let v = command.v; v < handler.version; v++) args = handler.upgrade ? handler.upgrade(v, args) : args;

  let result;
  try {
    result = handler.resolve(input.state, args, input.dice, author);
  } catch (error) {
    if (error instanceof ArgsError) return rejected([reason('invalidArgs')]);
    throw error;
  }
  if ('reject' in result) return rejected(result.reject);
  const { effects } = result;
  const rolls = result.rolls && result.rolls.length > 0 ? { rolls: result.rolls } : {};

  const permission = permissionFor(input, author, handler.category, effects);
  if (permission === 'no') return rejected([reason('permission')]);
  const checked = input.rules(input.state, { type: command.type, args }, effects);
  if (checked.hard.length > 0) return rejected(checked.hard);
  const houseRules = input.state.campaign.houseRules;
  const broken: RuleId[] = checked.broken.filter((rule) => !Object.hasOwn(houseRules, rule));

  const why: Reason[] = [];
  if (permission === 'approval' && !granted) why.push(reason('permission'));
  if (broken.length > 0 && !author.isDm && !granted) why.push(reason('rules'));
  const exceptions = broken.length > 0 ? { exceptions: broken } : {};
  if (why.length > 0) return { status: 'pending', reasons: why, effects: [], ...exceptions };
  return { status: 'accepted', effects, ...rolls, ...exceptions };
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
  const device = command.args['device'];
  if (command.type === 'revokeDevice' && typeof device === 'string' && !revocableByDevice(input.trust, device, input.presented)) {
    return { kind: 'record', resolution: rejected([reason('holdsGrant')]) };
  }
  return { kind: 'record', resolution: evaluate(input, command, author, { granted: false }) };
}
