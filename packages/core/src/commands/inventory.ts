// Inventory commands: items with their quantity, worn or not, attuned or not, and coins.
// Quantities and coins are counters, so uses made at once add up; equipped and attuned are written fields.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character, ItemInstance } from '../state/types.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';

export const MAX_QUANTITY = 10_000;
const MAX_COINS = 1_000_000;
export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;

export const itemInstanceId = v.pipe(v.string(), v.regex(/^itm_[A-Za-z0-9_-]{4,40}$/));
const quantity = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_QUANTITY));
export const coinAmount = v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_COINS)));
const coinsSchema = v.strictObject({
  character: characterId,
  coins: v.strictObject({ cp: coinAmount, sp: coinAmount, ep: coinAmount, gp: coinAmount, pp: coinAmount }),
});
const instanceSchema = v.strictObject({ character: characterId, instance: itemInstanceId });

type WithItem = (c: Character, item: ItemInstance, path: readonly string[]) => HandlerResult;

function withItem(state: CampaignState, characterKey: string, instance: string, run: WithItem): HandlerResult {
  const c = own(state.characters, characterKey);
  if (!c) return refuse('noCharacter');
  const item = own(c.inventory, instance);
  return item ? run(c, item, ['characters', c.id, 'inventory', instance]) : refuse('noItem');
}

/** A written flag of an item set to `value`; nothing when it already is. */
const flag = (field: 'equipped' | 'attuned', value: boolean): Handler['resolve'] => (state, args) => {
  const a = parseArgs(instanceSchema, args);
  return withItem(state, a.character, a.instance, (_c, item, path) =>
    item[field] === value ? done() : done(set([...path, field], value, item[field])),
  );
};

/** Each coin of `coins` added `sign` times. */
export function coinEffects(c: Character, coins: Readonly<Record<string, number | undefined>>, sign: 1 | -1): Effect[] {
  return COINS.flatMap((coin) => {
    const amount = coins[coin] ?? 0;
    return amount === 0 ? [] : [add(['characters', c.id, 'coins', coin], sign * amount)];
  });
}

const inventory = (resolve: Handler['resolve']): Handler => ({ category: 'inventory', version: 1, resolve });
/** New items and coins: a category of its own, so the DM decides whether players may give themselves loot. */
const acquire = (resolve: Handler['resolve']): Handler => ({ category: 'acquire', version: 1, resolve });

const removeItem: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, instance: itemInstanceId, quantity }), args);
  return withItem(state, a.character, a.instance, (_c, item, path) => {
    if (a.quantity > item.quantity) return refuse('notEnough');
    return a.quantity === item.quantity ? done(drop(path, item)) : done(add([...path, 'quantity'], -a.quantity));
  });
};

const gainItem: Handler['resolve'] = (state, args) => {
  const a = parseArgs(v.strictObject({ character: characterId, instance: itemInstanceId, quantity }), args);
  return withItem(state, a.character, a.instance, (_c, item, path) =>
    item.quantity + a.quantity > MAX_QUANTITY ? refuse('outOfRange', { now: item.quantity }) : done(add([...path, 'quantity'], a.quantity)),
  );
};

const gainCoins: Handler['resolve'] = (state, args) => {
  const a = parseArgs(coinsSchema, args);
  const c = own(state.characters, a.character);
  return c ? done(...coinEffects(c, a.coins, 1)) : refuse('noCharacter');
};

const spendCoins: Handler['resolve'] = (state, args) => {
  const a = parseArgs(coinsSchema, args);
  const c = own(state.characters, a.character);
  if (!c) return refuse('noCharacter');
  if (COINS.some((coin) => (a.coins[coin] ?? 0) > c.coins[coin])) return refuse('notEnoughCoins');
  return done(...coinEffects(c, a.coins, -1));
};

export function inventoryHandlers(packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const addItem: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(v.strictObject({ character: characterId, id: itemInstanceId, item: contentId, quantity }), args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    if (own(c.inventory, a.id)) return refuse('exists');
    const entry = knownTo(packs, players, by)(a.item, 'item');
    if (entry === null) return refuse('unknownContent');
    const item: ItemInstance = { entry, shownAs: null, quantity: a.quantity, charges: 0, equipped: false, attuned: false };
    return done(put(['characters', c.id, 'inventory', a.id], item, undefined));
  };

  const attune: Handler['resolve'] = (state, args) => {
    const a = parseArgs(instanceSchema, args);
    return withItem(state, a.character, a.instance, (_c, item, path) => {
      if (!packs.attunement(item.entry)) return refuse('noAttunement');
      return item.attuned ? done() : done(set([...path, 'attuned'], true, false));
    });
  };

  return {
    addItem: acquire(addItem),
    gainItem: acquire(gainItem),
    removeItem: inventory(removeItem),
    equip: inventory(flag('equipped', true)),
    unequip: inventory(flag('equipped', false)),
    attune: inventory(attune),
    unattune: inventory(flag('attuned', false)),
    gainCoins: acquire(gainCoins),
    spendCoins: inventory(spendCoins),
  };
}
