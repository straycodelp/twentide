// Decisions: approve, deny and withdraw decide the pending command named in their `command` argument.
import type { Command, CommandKey } from './types.ts';

export const DECISION_TYPES: ReadonlySet<string> = new Set(['approve', 'deny', 'withdraw']);

/** The command a decision decides; null for any other command. */
export function decidedKey(command: Pick<Command, 'type' | 'args'> | undefined): CommandKey | null {
  if (!command || !DECISION_TYPES.has(command.type)) return null;
  const target = command.args['command'];
  return typeof target === 'string' ? target : null;
}
