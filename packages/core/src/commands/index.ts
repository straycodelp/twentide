// Command handlers. Decisions live in the pipeline.
import type { Handler } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { activeHandlers } from './active.ts';
import { campaignHandlers, packHandlers } from './campaign.ts';
import { characterHandlers } from './character.ts';
import { combatHandlers } from './combat.ts';
import { concentrationHandlers } from './concentration.ts';
import { correctHandlers } from './correct.ts';
import { own } from './effects.ts';
import { encounterHandlers } from './encounters.ts';
import { experienceHandlers } from './experience.ts';
import { featureHandlers } from './features.ts';
import { grantedHandlers } from './granted.ts';
import { importHandlers } from './import.ts';
import { inventoryHandlers } from './inventory.ts';
import { journalHandlers } from './journal.ts';
import { makingHandlers } from './making.ts';
import { movingHandlers } from './moving.ts';
import { emptiesWithModes, type SheetFor } from './modes.ts';
import { counterLimit, playHandlers } from './play.ts';
import { spellHandlers } from './spells.ts';
import { targetHandlers } from './targets.ts';

/** `playerPacks`: the ids of the packs players may see; given, players' commands know only their entries. */
export function createHandlers(engine: RulesEngine, packs: RulesPacks, playerPacks?: ReadonlySet<string>): Readonly<Record<string, Handler>> {
  const handlers: Readonly<Record<string, Handler>> = {
    ...campaignHandlers, ...packHandlers(packs), ...characterHandlers(engine, packs, playerPacks), ...playHandlers(engine, packs, playerPacks), ...inventoryHandlers(packs, playerPacks), ...movingHandlers, ...importHandlers(packs, playerPacks),
    ...activeHandlers(engine, packs, playerPacks), ...combatHandlers(engine, packs), ...encounterHandlers(packs), ...spellHandlers(engine, packs, playerPacks),
    ...correctHandlers(engine, packs, playerPacks), ...featureHandlers(engine, packs, playerPacks), ...concentrationHandlers(engine, packs),
    ...grantedHandlers(engine, packs, playerPacks), ...targetHandlers(engine, packs), ...makingHandlers(engine, packs, playerPacks), ...experienceHandlers, ...journalHandlers,
  };
  const limit = counterLimit(engine, packs);
  const sheetFor: SheetFor = (state, id) => {
    const character = own(state.characters, id);
    return character ? sheetOf(engine, packs, character) : null;
  };
  return Object.fromEntries(Object.entries(handlers).map(([type, handler]) => [type, emptiesWithModes(handler, packs, limit, sheetFor)]));
}
