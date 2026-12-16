// Replay: applies recorded effects and keeps `dedup` and `pending` from fact fields.
import { commandKey } from '../log/command.ts';
import { applyEffects } from '../log/effects.ts';
import type { Command, Fact, LogPoint } from '../log/types.ts';
import { addCounter } from './dedup.ts';
import { StateError } from './errors.ts';
import type { CampaignState, Pending, PendingWhy } from './types.ts';
import { decidedKey } from '../log/decision.ts';
import { keyId } from '../trust/keys.ts';

/** The schema facts are written against today. */
export const STATE_SCHEMA_VERSION = 1;

/** Parts of the state that only replay writes: a fact's effects may not touch them. */
const BOOKKEEPING: ReadonlySet<string> = new Set<keyof CampaignState>(['dedup', 'pending']);

const PENDING_WHY: ReadonlySet<string> = new Set<PendingWhy>(['permission', 'rules', 'version', 'conflict']);

function commandOf(fact: Fact): Command | undefined {
  if (fact.kind === 'system') return undefined;
  if (!fact.command) throw new StateError('malformed', `command fact ${fact.epoch}:${fact.seq} has no command`);
  return fact.command;
}

function pendingEntry(fact: Fact, command: Command): Pending {
  const why = (fact.reasons ?? []).map((reason) => reason.code).filter((code): code is PendingWhy => PENDING_WHY.has(code));
  if (why.length === 0) throw new StateError('malformed', `pending fact ${fact.epoch}:${fact.seq} has no reason`);
  return {
    command,
    why,
    ...(fact.exceptions ? { exceptions: fact.exceptions } : {}),
    at: { epoch: fact.epoch, seq: fact.seq },
  };
}

function withPending(pending: CampaignState['pending'], fact: Fact, command: Command | undefined): CampaignState['pending'] {
  let out = pending;
  for (const key of new Set([fact.resolves, decidedKey(command)])) {
    if (key === undefined || key === null) continue;
    const { [key]: _resolved, ...rest } = out;
    out = rest;
  }
  if (fact.status !== 'pending') return out;
  if (!command) throw new StateError('malformed', `system fact ${fact.epoch}:${fact.seq} cannot be pending`);
  return { ...out, [commandKey(command)]: pendingEntry(fact, command) };
}

/**
 * Counters are kept per device identity, the key's X25519 form: the two Ed25519 encodings of one key share one
 * space of counters.
 */
export const dedupKey = (dev: string): string => keyId(dev) ?? dev;

/** The state after `fact`. The input is not modified. */
export function applyFact(state: CampaignState, fact: Fact): CampaignState {
  if (fact.sv > STATE_SCHEMA_VERSION) throw new StateError('schema', `fact of state schema ${fact.sv} needs a newer version`);
  if (fact.status !== 'accepted' && fact.effects.length > 0) {
    throw new StateError('malformed', `${fact.status} fact ${fact.epoch}:${fact.seq} has effects`);
  }
  if (fact.effects.some((effect) => BOOKKEEPING.has(effect.path[0] ?? ''))) {
    throw new StateError('malformed', `fact ${fact.epoch}:${fact.seq} writes the state's bookkeeping`);
  }
  const command = commandOf(fact);
  const applied = applyEffects(state as unknown as Record<string, unknown>, fact.effects) as unknown as CampaignState;
  const device = command ? dedupKey(command.id.dev) : null;
  const dedup = command && device !== null
    ? { ...applied.dedup, [device]: addCounter(applied.dedup[device] ?? [], command.id.n) }
    : applied.dedup;
  return { ...applied, dedup, pending: withPending(applied.pending, fact, command) };
}

/** A state and the last fact applied to it; `at` is null before the first fact of the campaign. */
export interface Replayed {
  readonly state: CampaignState
  readonly at: LogPoint | null
}

function checkOrder(at: LogPoint | null, fact: Fact): void {
  const follows = at?.epoch === fact.epoch ? fact.seq === at.seq + 1 : fact.seq === 1;
  if (!follows) {
    throw new StateError('order', `fact ${fact.epoch}:${fact.seq} does not follow ${at ? `${at.epoch}:${at.seq}` : 'the start'}`);
  }
}

/**
 * Applies `facts` after `from`, which may be a snapshot. It checks only their order: hashes, signatures and
 * parents are the business of `verifyEpoch` and the table.
 */
export function replay(from: Replayed, facts: readonly Fact[]): Replayed {
  return facts.reduce<Replayed>((current, fact) => {
    checkOrder(current.at, fact);
    return { state: applyFact(current.state, fact), at: { epoch: fact.epoch, seq: fact.seq } };
  }, from);
}
