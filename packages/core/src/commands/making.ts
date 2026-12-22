// Items a feature makes, and the rest that takes them away.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler } from '../pipeline/types.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character, CharacterId, ItemInstance } from '../state/types.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { drop, own, put, refuse } from './effects.ts';
import { itemInstanceId, quantity } from './inventory.ts';
import { costOf, holdsEntry, takeCosts } from './modes.ts';
import { counterLimit, playSheet } from './play.ts';
import { levelSlot, pactSlot, slotFor } from './slots.ts';

const MAX_AT_ONCE = 20;

const schema = v.strictObject({
  character: characterId,
  feature: contentId,
  /** What is made, by the id each has in the inventory. */
  items: v.pipe(v.record(itemInstanceId, v.strictObject({ item: contentId, quantity })), v.minEntries(1), v.maxEntries(MAX_AT_ONCE)),
  /** What the feature costs for each; a slot, for one alone; null spends nothing. */
  pay: v.nullable(v.union([v.strictObject({ use: v.literal(true) }), levelSlot, pactSlot])),
});

export function makingHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const makeItems: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(schema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    if (!sheet) return refuse('badCharacter');
    const feature = packs.resolve(a.feature);
    if (feature === null || !holdsEntry(sheet, feature)) return refuse('noFeature');
    const facts = packs.makes(feature);
    if (facts === null) return refuse('nothingToMake');

    const known = knownTo(packs, players, by);
    const made = Object.entries(a.items).map(([id, { item, quantity: count }]) => ({ id, entry: known(item, 'item'), count }));
    if (made.some((m) => own(c.inventory, m.id))) return refuse('exists');
    const puts = made.flatMap(({ id, entry, count }): Effect[] => {
      if (entry === null || !facts.items.includes(entry)) return [];
      const item: ItemInstance = { entry, shownAs: null, quantity: count, charges: 0, used: 0, equipped: false, attuned: false, lasts: { until: facts.lasts, of: c.id } };
      return [put(['characters', c.id, 'inventory', id], item, undefined)];
    });
    if (puts.length < made.length) return refuse('notMade');

    const total = made.reduce((sum, m) => sum + m.count, 0);
    const costs = costOf(c, sheet, feature).map((cost) => ({ ...cost, amount: cost.amount * total }));
    if (a.pay === null) return { effects: puts, broken: costs.length > 0 ? ['featureNotPaid'] : [] };
    if ('use' in a.pay) {
      const paid = takeCosts(c, costs);
      return 'reject' in paid ? paid : { effects: [...paid.effects, ...puts] };
    }
    if (facts.slot === null || total !== 1) return refuse('invalidArgs');
    const slot = slotFor(c, sheet, a.pay, facts.slot);
    return slot === null ? refuse('noSlot') : { effects: [slot.effect, ...puts] };
  };

  return { makeItems: { category: 'play', version: 1, resolve: makeItems, limit: counterLimit(engine, packs) } };
}

/** Whether a rest of `resting` takes the item away. */
export const goesAt = (item: ItemInstance, resting: CharacterId, kind: 'shortRest' | 'longRest'): boolean =>
  item.lasts?.of === resting && (kind === 'longRest' || item.lasts.until === 'shortRest');

/** The drops of what `c` made until this rest, on every character and in the stash. */
export function madeDrops(state: CampaignState, c: Character, kind: 'shortRest' | 'longRest'): Effect[] {
  const holders = [...Object.values(state.characters).map((h) => ({ path: ['characters', h.id], inventory: h.inventory })), { path: ['stash'], inventory: state.stash.inventory }];
  return holders.flatMap(({ path, inventory }) => Object.entries(inventory).flatMap(([id, item]) => (goesAt(item, c.id, kind) ? [drop([...path, 'inventory', id], item)] : [])));
}

/** Whether an effect is on an item that somebody else made: a rest that takes it away, or its undo, follows from who made it. */
export function madeByAnother(effect: Effect): boolean {
  const [root, holder, field] = effect.path;
  if (root !== 'characters' || field !== 'inventory' || effect.path.length !== 4 || (effect.op !== 'put' && effect.op !== 'drop')) return false;
  const { lasts } = (effect.op === 'put' ? effect.value : effect.prev) as unknown as ItemInstance;
  return lasts !== undefined && lasts.of !== holder;
}
