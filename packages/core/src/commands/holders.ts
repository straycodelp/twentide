// Who holds items and coins: a character, or the party's stash.
import * as v from 'valibot';
import type { Path } from '../log/types.ts';
import type { HandlerResult } from '../pipeline/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { characterId } from './args.ts';
import { own, refuse } from './effects.ts';

/** How `from` and `to` name the stash. */
export const STASH = 'stash';

/** The arguments that say whose: a character, or `stash: true`. Exactly one of them. */
export const whose = { character: v.optional(characterId), stash: v.optional(v.literal(true)) };
export type Whose = { readonly character?: string | undefined, readonly stash?: true | undefined };

export interface Holder {
  readonly path: Path
  readonly inventory: Character['inventory']
  readonly coins: Character['coins']
}

export const isHolder = (x: Holder | HandlerResult): x is Holder => 'path' in x;

/** The holder `id` names: a character, or the stash. */
export function holderNamed(state: CampaignState, id: string): Holder | HandlerResult {
  if (id === STASH) return { path: ['stash'], ...state.stash };
  const c = own(state.characters, id);
  return c ? { path: ['characters', c.id], inventory: c.inventory, coins: c.coins } : refuse('noCharacter');
}

export function holderOf(state: CampaignState, { character, stash }: Whose): Holder | HandlerResult {
  if ((character === undefined) === (stash === undefined)) return refuse('invalidArgs');
  return holderNamed(state, character ?? STASH);
}
