import type { CampaignId } from '../log/types.ts';
import type { CampaignState, Stash } from './types.ts';

export const emptyStash = (): Stash => ({ inventory: {}, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });

/** The state before the first fact of a campaign. An empty permission matrix means the defaults. */
export function emptyState(id: CampaignId): CampaignState {
  return {
    campaign: {
      id,
      name: '',
      packs: {},
      engine: '',
      settings: { visibility: { during: 'summary', outside: 'none' }, conflictWinner: 'player' },
      houseRules: {},
      roomSecret: '',
    },
    members: {},
    devices: {},
    permissions: { table: {}, players: {} },
    characters: {},
    stash: emptyStash(),
    world: {},
    combat: null,
    pending: {},
  };
}
