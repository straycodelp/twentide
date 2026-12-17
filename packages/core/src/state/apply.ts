// Replay: applies recorded effects and keeps `pending` from fact fields.
import { commandKey } from '../log/command.ts';
import { applyEffects } from '../log/effects.ts';
import type { Command, Fact, LogPoint } from '../log/types.ts';
import { StateError } from './errors.ts';
import { migrateState, STATE_SCHEMA_VERSION } from './migrations.ts';
import type { CampaignState, Pending, PendingWhy } from './types.ts';
import { decidedKey } from '../log/decision.ts';

/** Parts of the state that only replay writes: a fact's effects may not touch them. */
const BOOKKEEPING: ReadonlySet<string> = new Set<keyof CampaignState>(['pending']);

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

/** The state after `fact`, which must be in the format the fact was written against. The input is not modified. */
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
  return { ...applied, pending: withPending(applied.pending, fact, command) };
}

/** A state and the last fact applied to it; `at` is null before the first fact of the campaign. */
export interface Replayed {
  readonly state: CampaignState
  readonly at: LogPoint | null
  /** The format of `state`. */
  readonly sv: number
}

function checkOrder(at: LogPoint | null, fact: Fact): void {
  const follows = at?.epoch === fact.epoch ? fact.seq === at.seq + 1 : fact.seq === 1;
  if (!follows) {
    throw new StateError('order', `fact ${fact.epoch}:${fact.seq} does not follow ${at ? `${at.epoch}:${at.seq}` : 'the start'}`);
  }
}

/**
 * Applies `facts` after `from`, which may be a snapshot, converting the state where their format changes. It checks
 * only their order: hashes, signatures and parents are the business of `verifyEpoch` and the table.
 */
export function replay(from: Replayed, facts: readonly Fact[]): Replayed {
  return facts.reduce<Replayed>((current, fact) => {
    checkOrder(current.at, fact);
    if (fact.sv > STATE_SCHEMA_VERSION) throw new StateError('schema', `fact of state schema ${fact.sv} needs a newer version`);
    const state = fact.sv === current.sv ? current.state : migrateState(current.state, current.sv, fact.sv);
    return { state: applyFact(state, fact), at: { epoch: fact.epoch, seq: fact.seq }, sv: fact.sv };
  }, from);
}
