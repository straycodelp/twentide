// Command handlers. Decisions live in the pipeline.
import type { Handler } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import { campaignHandlers } from './campaign.ts';
import { characterHandlers } from './character.ts';

export function createHandlers(packs: RulesPacks): Readonly<Record<string, Handler>> {
  return { ...campaignHandlers, ...characterHandlers(packs) };
}
