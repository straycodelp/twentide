// The formats of the state, and the step from each to the next. The log is signed and never
// rewritten: replay converts the state where the first fact of a newer format comes. A published step never changes,
// and uses nothing of today's code that may: another result would not match what later facts recorded. It converts each
// object from that object alone, and accepts a state with parts missing: a single fact and a player's own characters
// are converted too.
import type { CampaignId } from '../log/types.ts';
import { StateError } from './errors.ts';
import type { CampaignState } from './types.ts';

type Tree = Readonly<Record<string, unknown>>;
type Step = (state: Tree) => Tree;

const isTree = (v: unknown): v is Tree => v !== null && typeof v === 'object' && !Array.isArray(v);
const treeOf = (v: unknown): Tree => (isTree(v) ? v : {});
const mapTree = (tree: Tree, of: (value: Tree, key: string) => Tree): Tree =>
  Object.fromEntries(Object.entries(tree).map(([key, value]) => [key, of(treeOf(value), key)]));

/** The start of a campaign in format 1. */
const firstState = (id: CampaignId): Tree => ({
  campaign: {
    id,
    name: '',
    packs: {},
    engine: '',
    settings: { visibility: { during: 'summary', outside: 'none' }, conflictWinner: 'player' },
    houseRules: {},
    roomSecret: '',
  },
  members: {},
  devices: {},
  permissions: { table: {}, players: {} },
  characters: {},
  world: {},
  combat: null,
  pending: {},
});

const ARMS_COLOURS = ['blue', 'red', 'green', 'purple', 'orange', 'teal', 'pink', 'gold', 'brown', 'slate'];

const colourOf = (id: string): string | undefined =>
  ARMS_COLOURS[[...id].reduce((sum, c) => (sum * 31 + (c.codePointAt(0) ?? 0)) % 65_521, 0) % ARMS_COLOURS.length];

/** Format 1 was written by several builds: 2 gives every character and item the fields the last of them wrote. */
function toFormat2(state: Tree): Tree {
  const item = (value: Tree): Tree => ({ equipped: false, ...value });
  const character = (c: Tree, id: string): Tree => {
    // Spells were one section for all classes, which no command could fill.
    const spells = Object.fromEntries(Object.entries(treeOf(c['spells'])).filter(([key]) => key.includes(':')));
    return {
      effects: {},
      overrides: {},
      arms: { colour: colourOf(id), second: 'white', pattern: 'chevron' },
      ...c,
      spells,
      inventory: mapTree(treeOf(c['inventory']), item),
    };
  };
  return { ...state, characters: mapTree(treeOf(state['characters']), character) };
}

/** 3 gives every character the record of what the DM granted it. */
const toFormat3 = (state: Tree): Tree => ({ ...state, characters: mapTree(treeOf(state['characters']), (c) => ({ granted: {}, ...c })) });

/** 4 gives every monster, in the fight and in the prepared encounters, an armor class and hit points not known. */
function toFormat4(state: Tree): Tree {
  const unknown = (m: Tree): Tree => ({ ac: null, maxHp: null, ...m });
  const combatant = (c: Tree): Tree => (c['kind'] === 'monster' ? unknown(c) : c);
  const combat = isTree(state['combat']) ? { ...state['combat'], combatants: mapTree(treeOf(state['combat']['combatants']), combatant) } : state['combat'];
  const encounter = (e: unknown, id: string): unknown =>
    id.startsWith('enc_') && isTree(e) && Array.isArray(e['monsters']) ? { ...e, monsters: e['monsters'].map((m: unknown) => unknown(treeOf(m))) } : e;
  const world = isTree(state['world']) ? Object.fromEntries(Object.entries(state['world']).map(([id, e]) => [id, encounter(e, id)])) : state['world'];
  return { ...state, ...(state['combat'] === undefined ? {} : { combat }), ...(state['world'] === undefined ? {} : { world }) };
}

/** The total that reaches each level, as it was when format 5 was made: a step uses nothing that may change. */
const FORMAT_5_EXPERIENCE = [0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000, 85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000, 305_000, 355_000];

/** 5 gives every character the experience of its level at least, with the points each level had to add. */
function toFormat5(state: Tree): Tree {
  const character = (c: Tree): Tree => {
    const classes = Array.isArray(c['classes']) ? c['classes'].map(treeOf) : [];
    const level = classes.reduce((sum, k) => sum + (typeof k['levels'] === 'number' ? k['levels'] : 0), 0);
    const earned = typeof c['experience'] === 'number' ? c['experience'] : 0;
    const lent = FORMAT_5_EXPERIENCE.slice(0, level).flatMap((total, i): [string, number][] => {
      const missing = total - Math.max(earned, FORMAT_5_EXPERIENCE[i - 1] ?? 0);
      return missing > 0 ? [[String(i + 1), missing]] : [];
    });
    return { ...c, experience: lent.reduce((sum, [, points]) => sum + points, earned), experienceLent: Object.fromEntries(lent) };
  };
  return { ...state, characters: mapTree(treeOf(state['characters']), character) };
}

/** The counter of an item's uses, as format 5 kept it on the character. */
const ITEM_USES = /^uses:([^:]+:item\/.+)$/;

/** 6 gives the campaign a stash, and moves the charges spent from the character to the item: to the one worn, of several. */
function toFormat6(state: Tree): Tree {
  const character = (c: Tree): Tree => {
    const inventory = mapTree(treeOf(c['inventory']), (item) => ({ used: 0, ...item }));
    const resources = Object.entries(treeOf(c['resources'])).map(([key, record]) => ({ key, record, entry: treeOf(record)['held'] === undefined ? ITEM_USES.exec(key)?.[1] : undefined }));
    const spent = resources.flatMap(({ record, entry }): [string, Tree][] => {
      if (entry === undefined) return [];
      const copies = Object.keys(inventory).filter((id) => treeOf(inventory[id])['entry'] === entry).toSorted();
      const id = copies.find((copy) => treeOf(inventory[copy])['equipped'] === true) ?? copies[0];
      return id === undefined ? [] : [[id, { ...treeOf(inventory[id]), used: treeOf(record)['used'] ?? 0 }]];
    });
    return {
      ...c,
      ...(c['inventory'] === undefined ? {} : { inventory: { ...inventory, ...Object.fromEntries(spent) } }),
      ...(c['resources'] === undefined ? {} : { resources: Object.fromEntries(resources.flatMap(({ key, record, entry }) => (entry === undefined ? [[key, record]] : []))) }),
    };
  };
  const stash = { inventory: {}, coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } };
  return { stash, ...state, characters: mapTree(treeOf(state['characters']), character) };
}

/** 7 gives every character the mark of one nobody plays, off; every character in a fight what is seen of it; every encounter its characters. */
function toFormat7(state: Tree): Tree {
  const combatant = (c: Tree): Tree => (c['kind'] === 'character' ? { reveal: 'name', ...c } : c);
  const { characters, combat, world } = state;
  return {
    ...state,
    ...(characters === undefined ? {} : { characters: mapTree(treeOf(characters), (c) => ({ npc: false, ...c })) }),
    ...(isTree(combat) ? { combat: { ...combat, combatants: mapTree(treeOf(combat['combatants']), combatant) } } : {}),
    ...(isTree(world) ? { world: Object.fromEntries(Object.entries(world).map(([id, e]) => [id, id.startsWith('enc_') && isTree(e) ? { characters: [], ...e } : e])) } : {}),
  };
}

/** `STEPS[0]` goes from format 1 to 2, and so on. */
const STEPS: readonly Step[] = [toFormat2, toFormat3, toFormat4, toFormat5, toFormat6, toFormat7];

/** The format facts are written against today. A change of the state's shape needs a new step. */
export const STATE_SCHEMA_VERSION = STEPS.length + 1;

/** `state` of format `from` in format `to`. The input is not modified. */
export function migrateState(state: CampaignState, from: number, to: number = STATE_SCHEMA_VERSION): CampaignState {
  if (from < 1 || to < from || to > STATE_SCHEMA_VERSION) throw new StateError('schema', `no way from state format ${from} to ${to}`);
  return STEPS.slice(from - 1, to - 1).reduce<Tree>((s, step) => step(s), state as unknown as Tree) as unknown as CampaignState;
}

/** Where the replay of a whole log starts: the empty state of the first format. */
export const logStart = (id: CampaignId): { readonly state: CampaignState, readonly at: null, readonly sv: number } => ({
  state: firstState(id) as unknown as CampaignState,
  at: null,
  sv: 1,
});
