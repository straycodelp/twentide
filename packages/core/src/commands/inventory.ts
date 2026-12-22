// Inventory commands: items with their quantity, worn or not, attuned or not, and coins.
// Quantities and coins are counters, so uses made at once add up; equipped and attuned are written fields.
import * as v from 'valibot';
import type { Effect, Path } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character, ItemInstance } from '../state/types.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';
import { holderOf, isHolder, whose, type Holder, type Whose } from './holders.ts';

export const MAX_QUANTITY = 10_000;
const MAX_COINS = 1_000_000;
export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;

export const itemInstanceId = v.pipe(v.string(), v.regex(/^itm_[A-Za-z0-9_-]{4,40}$/));
export const quantity = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_QUANTITY));
export const coinAmount = v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_COINS)));
export const coins = v.strictObject({ cp: coinAmount, sp: coinAmount, ep: coinAmount, gp: coinAmount, pp: coinAmount });
const coinsSchema = v.strictObject({ ...whose, coins });
const quantitySchema = v.strictObject({ ...whose, instance: itemInstanceId, quantity });
const addSchema = v.strictObject({ ...whose, id: itemInstanceId, item: contentId, shownAs: v.optional(contentId), quantity });
const instanceSchema = v.strictObject({ character: characterId, instance: itemInstanceId });

function withHolder(state: CampaignState, args: Whose, run: (holder: Holder) => HandlerResult): HandlerResult {
  const holder = holderOf(state, args);
  return isHolder(holder) ? run(holder) : holder;
}

const withItem = (state: CampaignState, args: Whose & { readonly instance: string }, run: (item: ItemInstance, path: Path) => HandlerResult): HandlerResult =>
  withHolder(state, args, ({ inventory, path }) => {
    const item = own(inventory, args.instance);
    return item ? run(item, [...path, 'inventory', args.instance]) : refuse('noItem');
  });

/** A written flag of an item set to `value`; nothing when it already is. */
const flag = (field: 'equipped' | 'attuned', value: boolean): Handler['resolve'] => (state, args) => {
  const a = parseArgs(instanceSchema, args);
  return withItem(state, a, (item, path) =>
    item[field] === value ? done() : done(set([...path, field], value, item[field])),
  );
};

type SomeCoins = Readonly<Record<string, number | undefined>>;

/** Whether `holder` has fewer of a coin than `coins` asks. */
export const lacksCoins = (holder: Pick<Character, 'coins'>, coins: SomeCoins): boolean => COINS.some((coin) => (coins[coin] ?? 0) > holder.coins[coin]);

/** Each coin of `coins` added `sign` times to those of the holder at `path`. */
export function coinEffects(path: Path, coins: SomeCoins, sign: 1 | -1): Effect[] {
  return COINS.flatMap((coin) => {
    const amount = coins[coin] ?? 0;
    return amount === 0 ? [] : [add([...path, 'coins', coin], sign * amount)];
  });
}

const inventory = (resolve: Handler['resolve']): Handler => ({ category: 'inventory', version: 1, resolve });
/** New items and coins: a category of its own, so the DM decides whether players may give themselves loot. */
const acquire = (resolve: Handler['resolve']): Handler => ({ category: 'acquire', version: 1, resolve });

const removeItem: Handler['resolve'] = (state, args) => {
  const a = parseArgs(quantitySchema, args);
  return withItem(state, a, (item, path) => {
    if (a.quantity > item.quantity) return refuse('notEnough');
    return a.quantity === item.quantity ? done(drop(path, item)) : done(add([...path, 'quantity'], -a.quantity));
  });
};

const gainItem: Handler['resolve'] = (state, args) => {
  const a = parseArgs(quantitySchema, args);
  return withItem(state, a, (item, path) =>
    item.quantity + a.quantity > MAX_QUANTITY ? refuse('outOfRange', { now: item.quantity }) : done(add([...path, 'quantity'], a.quantity)),
  );
};

const gainCoins: Handler['resolve'] = (state, args) => {
  const a = parseArgs(coinsSchema, args);
  return withHolder(state, a, ({ path }) => done(...coinEffects(path, a.coins, 1)));
};

const spendCoins: Handler['resolve'] = (state, args) => {
  const a = parseArgs(coinsSchema, args);
  return withHolder(state, a, (holder) => (lacksCoins(holder, a.coins) ? refuse('notEnoughCoins') : done(...coinEffects(holder.path, a.coins, -1))));
};

export function inventoryHandlers(packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const addItem: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(addSchema, args);
    // What an item only looks like is the DM's to say, and has to be something the players' devices know.
    if (a.shownAs !== undefined && !by.isDm) return refuse('permission');
    return withHolder(state, a, ({ inventory, path }) => {
      if (own(inventory, a.id)) return refuse('exists');
      const entry = knownTo(packs, players, by)(a.item, 'item');
      const looks = a.shownAs === undefined ? null : knownTo(packs, players, { ...by, isDm: false })(a.shownAs, 'item');
      if (entry === null || (a.shownAs !== undefined && looks === null)) return refuse('unknownContent');
      const item: ItemInstance = { entry, shownAs: looks === entry ? null : looks, quantity: a.quantity, charges: 0, used: 0, equipped: false, attuned: false };
      return done(put([...path, 'inventory', a.id], item, undefined));
    });
  };

  const attune: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(instanceSchema, args);
    return withItem(state, a, (item, path) => {
      // A player is answered by what the item looks like: another answer would tell it apart.
      if (!packs.attunement(by.isDm ? item.entry : (item.shownAs ?? item.entry))) return refuse('noAttunement');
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
