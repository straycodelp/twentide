// Command handlers. Decisions live in the pipeline.
import type { Handler } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import { campaignHandlers } from './campaign.ts';
import { characterHandlers } from './character.ts';

/** `playerPacks`: the ids of the packs players may see; given, players' commands know only their entries. */
export function createHandlers(packs: RulesPacks, playerPacks?: ReadonlySet<string>): Readonly<Record<string, Handler>> {
  return { ...campaignHandlers, ...characterHandlers(packs, playerPacks) };
}
