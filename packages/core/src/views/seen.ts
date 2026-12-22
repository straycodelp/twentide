// What players see of items not yet identified: what they look like, and nothing that tells them apart.
import type { CampaignState, Character, ItemInstance } from '../state/types.ts';

/** The item as a plain one of what it looks like: no charges either, which would say it is more. */
export const seenItem = (item: ItemInstance): ItemInstance => (item.shownAs === null ? item : { ...item, entry: item.shownAs, shownAs: null, charges: 0, used: 0 });

export const seenItems = (inventory: Character['inventory']): Character['inventory'] =>
  Object.fromEntries(Object.entries(inventory).map(([id, item]) => [id, seenItem(item)]));

const seen = new WeakMap<Character, Character>();

/** The character as its own player sees what it carries; itself when everything is identified. The same one gives the same result. */
function seenCharacter(c: Character): Character {
  if (Object.values(c.inventory).every((i) => i.shownAs === null)) return c;
  const known = seen.get(c);
  if (known) return known;
  const made = { ...c, inventory: seenItems(c.inventory) };
  seen.set(c, made);
  return made;
}

/** The state whose sheets may go to players: a number moved by an item not identified would give it away. */
export const seenState = (state: CampaignState): CampaignState => ({
  ...state,
  characters: Object.fromEntries(Object.entries(state.characters).map(([id, c]) => [id, seenCharacter(c)])),
});
