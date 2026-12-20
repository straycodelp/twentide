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

/** `STEPS[0]` goes from format 1 to 2, and so on. */
const STEPS: readonly Step[] = [toFormat2, toFormat3, toFormat4];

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
