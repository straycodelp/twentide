// Heroic Inspiration: the DM gives it, a player spends it, and a feature that gives it needs nobody.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler } from '../pipeline/types.ts';
import type { DerivedSheet, InspirationGrant, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Category, Character, CharacterId } from '../state/types.ts';
import { characterId, parseArgs } from './args.ts';
import { add, done, own, refuse } from './effects.ts';

/** One or none: a counter, so a grant and a use made apart both count. */
export const MAX_INSPIRATION = 1;

/** Whether one of the character's features, traits or feats gives Heroic Inspiration this way. */
export function grantsInspiration(packs: RulesPacks, sheet: DerivedSheet, grant: InspirationGrant): boolean {
  return [...sheet.features, ...sheet.traits, ...sheet.feats].some((id) => packs.heroicInspiration(id) === grant);
}

/** The effect that gives the character Heroic Inspiration; none while they have it. */
export const gainInspiration = (c: Character): Effect[] => (c.inspiration >= MAX_INSPIRATION ? [] : [add(['characters', c.id, 'inspiration'], 1)]);

/** Whether the fight's turn is the character's. */
function onTheirTurn(state: CampaignState, id: CharacterId): boolean {
  const turn = state.combat?.turn;
  const combatant = state.combat && turn != null ? own(state.combat.combatants, turn) : undefined;
  return combatant?.kind === 'character' && combatant.character === id;
}

const gained = (effects: readonly Effect[]): CharacterId | undefined => {
  const effect = effects.find((e) => e.op === 'add' && e.by > 0 && e.path[0] === 'characters' && e.path[2] === 'inspiration');
  return effect?.path[1];
};

/** Gives or spends it; doing either again changes nothing. */
const change = (by: 1 | -1): Handler['resolve'] => (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId }), args);
  const c = own(state.characters, a.character);
  if (!c) return refuse('noCharacter');
  const next = c.inspiration + by;
  return next < 0 || next > MAX_INSPIRATION ? done() : done(add(['characters', c.id, 'inspiration'], by));
};

type SheetOf = (c: Character) => DerivedSheet | null;

export function inspirationHandlers(packs: RulesPacks, sheetOf: SheetOf, limit: NonNullable<Handler['limit']>): Readonly<Record<string, Handler>> {
  /**
   * Giving it is the DM's (`acquire`), unless a feature lets the character give it to themselves at the start of
   * their turn in a fight. Taking it away, an undo included, is play.
   */
  const categoryOf = (state: CampaignState, effects: readonly Effect[]): Category => {
    const id = gained(effects);
    if (id === undefined) return 'play';
    const c = own(state.characters, id);
    const sheet = c ? sheetOf(c) : null;
    return sheet && onTheirTurn(state, id) && grantsInspiration(packs, sheet, 'turnStart') ? 'play' : 'acquire';
  };

  return {
    gainInspiration: { category: 'acquire', version: 1, resolve: change(1), limit, categoryOf },
    useInspiration: { category: 'play', version: 1, resolve: change(-1), limit },
  };
}
