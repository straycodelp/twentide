// Command handlers. Decisions live in the pipeline.
import type { Handler } from '../pipeline/types.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { activeHandlers } from './active.ts';
import { campaignHandlers, packHandlers } from './campaign.ts';
import { characterHandlers } from './character.ts';
import { combatHandlers } from './combat.ts';
import { correctHandlers } from './correct.ts';
import { encounterHandlers } from './encounters.ts';
import { inventoryHandlers } from './inventory.ts';
import { playHandlers } from './play.ts';
import { spellHandlers } from './spells.ts';

/** `playerPacks`: the ids of the packs players may see; given, players' commands know only their entries. */
export function createHandlers(engine: RulesEngine, packs: RulesPacks, playerPacks?: ReadonlySet<string>): Readonly<Record<string, Handler>> {
  return {
    ...campaignHandlers, ...packHandlers(packs), ...characterHandlers(engine, packs, playerPacks), ...playHandlers(engine, packs, playerPacks), ...inventoryHandlers(packs, playerPacks),
    ...activeHandlers(engine, packs, playerPacks), ...combatHandlers(engine, packs), ...encounterHandlers(packs), ...spellHandlers(engine, packs, playerPacks),
    ...correctHandlers(engine, packs, playerPacks),
  };
}
