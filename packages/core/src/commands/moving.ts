// Items and coins that change hands, and items identified.
import * as v from 'valibot';
import type { Handler } from '../pipeline/types.ts';
import type { ItemInstance } from '../state/types.ts';
import { characterId, parseArgs } from './args.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';
import { holderNamed, holderOf, isHolder, STASH, whose } from './holders.ts';
import { coinEffects, coins, itemInstanceId, lacksCoins, quantity } from './inventory.ts';

const holder = v.union([characterId, v.literal(STASH)]);
const giveSchema = v.strictObject({ from: holder, to: holder, instance: itemInstanceId, id: itemInstanceId, quantity });
const coinsSchema = v.strictObject({ from: holder, to: holder, coins });
const identifySchema = v.strictObject({ ...whose, instance: itemInstanceId });

/** What arrives: neither worn nor attuned. The charges spent go with the last of them, and stay with those kept. */
const moved = (item: ItemInstance, count: number): ItemInstance => {
  const whole = count === item.quantity;
  return { ...item, quantity: count, charges: whole ? item.charges : 0, used: whole ? item.used : 0, equipped: false, attuned: false };
};

/** The item arrives under `id`, an instance of its own: joined to a like one, it would say whether the two are the same. */
const giveItem: Handler['resolve'] = (state, args) => {
  const a = parseArgs(giveSchema, args);
  if (a.from === a.to) return refuse('invalidArgs');
  const from = holderNamed(state, a.from);
  if (!isHolder(from)) return from;
  const to = holderNamed(state, a.to);
  if (!isHolder(to)) return to;
  const item = own(from.inventory, a.instance);
  if (!item) return refuse('noItem');
  if (own(to.inventory, a.id)) return refuse('exists');
  if (a.quantity > item.quantity) return refuse('notEnough');
  const path = [...from.path, 'inventory', a.instance];
  const leaves = a.quantity === item.quantity ? drop(path, item) : add([...path, 'quantity'], -a.quantity);
  return done(leaves, put([...to.path, 'inventory', a.id], moved(item, a.quantity), undefined));
};

const moveCoins: Handler['resolve'] = (state, args) => {
  const a = parseArgs(coinsSchema, args);
  if (a.from === a.to) return refuse('invalidArgs');
  const from = holderNamed(state, a.from);
  if (!isHolder(from)) return from;
  const to = holderNamed(state, a.to);
  if (!isHolder(to)) return to;
  if (lacksCoins(from, a.coins)) return refuse('notEnoughCoins');
  return done(...coinEffects(from.path, a.coins, -1), ...coinEffects(to.path, a.coins, 1));
};

/** The DM's alone, refused before looking: the answer would tell a player which of their items are not what they look like. */
const identifyItem: Handler['resolve'] = (state, args, _dice, by) => {
  const a = parseArgs(identifySchema, args);
  if (!by.isDm) return refuse('permission');
  const found = holderOf(state, a);
  if (!isHolder(found)) return found;
  const item = own(found.inventory, a.instance);
  if (!item) return refuse('noItem');
  return item.shownAs === null ? done() : done(set([...found.path, 'inventory', a.instance, 'shownAs'], null, item.shownAs));
};

/**
 * What arrives at a character somebody plays: a gift needs the permission of who gives alone. What leaves still counts, so nobody
 * takes from another's character by themselves.
 */
const arrives: NonNullable<Handler['consequential']> = (effect, state) => {
  const [root, id, field] = effect.path;
  const c = root === 'characters' && id !== undefined ? own(state.characters, id) : undefined;
  if (!c || c.owner === null || c.archived) return false;
  return (field === 'inventory' && effect.op === 'put') || (field === 'coins' && effect.op === 'add' && effect.by > 0);
};

export const movingHandlers: Readonly<Record<string, Handler>> = {
  giveItem: { category: 'inventory', version: 1, consequential: arrives, resolve: giveItem },
  moveCoins: { category: 'inventory', version: 1, consequential: arrives, resolve: moveCoins },
  identifyItem: { category: 'world', version: 1, resolve: identifyItem },
};
