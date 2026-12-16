// What a client shows: the confirmed view, then each of its commands without an outcome, predicted in order.
import { commandKey } from '../log/command.ts';
import { applyEffects, type Tree } from '../log/effects.ts';
import type { Command, CommandKey } from '../log/types.ts';
import type { Prediction } from '../views/predict.ts';
import type { PlayerView, View } from '../views/types.ts';
import type { OutboxEntry } from './client.ts';

/** How a command of the outbox shows: applied at once, waiting for the DM, or sent and not yet answered. */
export type ShownStatus = 'applied' | 'waiting' | 'sent';

export type Predictor = (view: PlayerView, command: Pick<Command, 'type' | 'v' | 'args'>) => Prediction;

export interface Shown {
  readonly view: View | null
  /** The commands of the outbox still without a final outcome. */
  readonly status: Readonly<Record<CommandKey, ShownStatus>>
}

export function shownView(view: View | null, outbox: readonly OutboxEntry[], predict?: Predictor): Shown {
  const status: Record<CommandKey, ShownStatus> = {};
  let current = view;
  for (const entry of outbox) {
    if (entry.dropped) continue;
    const key = commandKey(entry.command);
    if (entry.result) {
      if (entry.result.status === 'pending') status[key] = 'waiting';
      continue;
    }
    if (current?.kind !== 'player' || !predict) {
      status[key] = 'sent';
      continue;
    }
    const prediction = predict(current, entry.command);
    if (prediction.kind !== 'applied') {
      status[key] = prediction.kind;
      continue;
    }
    try {
      current = applyEffects(current as unknown as Tree, prediction.effects) as unknown as PlayerView;
      status[key] = 'applied';
    } catch {
      // The view moved under the command: the table decides.
      status[key] = 'sent';
    }
  }
  return { view: current, status };
}
