// Client-side prediction from a player's view.
import type { Command, Effect } from '../log/types.ts';
import { DECIDE_TYPES } from '../pipeline/decide.ts';
import { resolveCommand } from '../pipeline/pipeline.ts';
import type { Handler, RulesCheck } from '../pipeline/types.ts';
import { createDice } from '../rules/dice.ts';
import { emptyState } from '../state/initial.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { matrixPermission } from '../permissions/matrix.ts';
import type { PlayerView } from './types.ts';

export type Prediction =
  /** Shown applied at once. */
  | { readonly kind: 'applied', readonly effects: readonly Effect[] }
  /** Shown as waiting for the DM. */
  | { readonly kind: 'waiting' }
  /** Shown as sent: the table decides (dice it rolls, data the view lacks, a refusal the view may not explain). */
  | { readonly kind: 'sent' };

const SENT: Prediction = { kind: 'sent' };
/** A seed the client never shares with the table: a prediction that rolls is never shown. */
const NO_SEED = new Uint8Array(32);

/** The part of the state the player's view holds: their own characters, their matrix row, the house rules. */
function stateOf(view: PlayerView): CampaignState {
  const base = emptyState(view.campaign.id);
  const mine = view.me.characters.flatMap((id) => {
    const c = view.characters[id];
    return c && 'rev' in c ? [[id, c as Character] as const] : [];
  });
  return {
    ...base,
    campaign: {
      ...base.campaign,
      name: view.campaign.name,
      settings: { ...base.campaign.settings, ...(view.campaign.settings.advancement && { advancement: view.campaign.settings.advancement }) },
      houseRules: Object.fromEntries(view.campaign.settings.houseRules.map((r) => [r, true])),
    },
    members: view.members,
    permissions: { table: view.campaign.settings.permissions, players: {} },
    characters: Object.fromEntries(mine),
    stash: view.stash,
  };
}

export function predict(
  view: PlayerView,
  command: Pick<Command, 'type' | 'v' | 'args'>,
  handlers: Readonly<Record<string, Handler>>,
  rules: RulesCheck,
): Prediction {
  if (DECIDE_TYPES.has(command.type)) return SENT;
  const state = stateOf(view);
  const author = { person: view.me.person, isDm: view.me.role === 'dm' };
  const resolution = resolveCommand(
    { state, handlers, permission: matrixPermission, rules, dice: createDice(NO_SEED) },
    command,
    author,
    { granted: false },
  );
  if (resolution.status === 'pending') return resolution.reasons?.some((r) => r.code === 'version') ? SENT : { kind: 'waiting' };
  if (resolution.status === 'rejected' || resolution.rolls) return SENT;
  // Effects outside the author's own characters and the party's stash are the table's to show.
  const own = new Set(view.me.characters);
  const local = resolution.effects.every((e) => e.path[0] === 'stash' || (e.path[0] === 'characters' && own.has(e.path[1] ?? '')));
  return local ? { kind: 'applied', effects: resolution.effects } : SENT;
}
