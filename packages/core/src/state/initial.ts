import type { CampaignId } from '../log/types.ts';
import type { CampaignState } from './types.ts';

/** The state before the first fact of a campaign. An empty permission matrix means the defaults of permissions.md. */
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
    world: {},
    combat: null,
    pending: {},
    dedup: {},
  };
}
