// A player's saved view in today's format, so an updated app shows the sheet before it reaches the table.
import { migrateState, STATE_SCHEMA_VERSION } from '../state/migrations.ts';
import { emptyStash } from '../state/initial.ts';
import type { CampaignState, Character } from '../state/types.ts';
import type { PlayerView, View } from './types.ts';

/**
 * The player's own characters are converted like the state. The other characters, the fight and the requests are the
 * table's to send, as is the history: it and the journal are empty in a view saved before views carried them. Null for a view that cannot be read
 * here: one of a newer app, or the DM's, whose table is at hand.
 */
export function convertView(view: View, from: number): View | null {
  if (from === STATE_SCHEMA_VERSION) return view.kind === 'player' && (view.history === undefined || view.journal === undefined) ? { ...(view as PlayerView), history: view.history ?? {}, journal: view.journal ?? {} } : view;
  if (from > STATE_SCHEMA_VERSION || view.kind !== 'player') return null;
  const own = Object.fromEntries(
    view.me.characters.flatMap((id): [string, Character][] => (Object.hasOwn(view.characters, id) ? [[id, view.characters[id] as Character]] : [])),
  );
  const { characters } = migrateState({ characters: own } as unknown as CampaignState, from);
  return { ...view, characters, stash: view.stash ?? emptyStash(), journal: view.journal ?? {}, combat: null, pending: {}, history: {} };
}
