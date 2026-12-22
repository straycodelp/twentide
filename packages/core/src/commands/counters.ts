// The counters of limited uses: spent and given back by hand. One filled in play keeps the points held and
// starts empty; the others keep the uses spent and start full.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import { counterAmong } from '../rules/stored-ids.ts';
import type { DerivedSheet, ResourceSheet, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { characterId, parseArgs } from './args.ts';
import { add, done, own, put, refuse } from './effects.ts';

const MAX_AMOUNT = 1_000;

const schema = v.strictObject({
  character: characterId,
  resource: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  amount: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_AMOUNT)),
});

/** What is kept of a counter, by the character or by the item whose charges they are; undefined until its first use. */
export const usesRecord = (c: Character, r: ResourceSheet): Character['resources'][string] | undefined =>
  r.item === undefined ? own(c.resources, r.stored ?? r.id) : own(c.inventory, r.item);

/** The counter of the sheet whose uses are saved under `key`. */
export const savedUnder = (sheet: DerivedSheet, key: string): ResourceSheet | undefined => sheet.resources.find((r) => (r.stored ?? r.id) === key);

/** How many uses or points are left. A counter past its maximum, lowered since, counts as at it. */
export function usesLeft(c: Character, r: ResourceSheet): number {
  const record = usesRecord(c, r);
  return r.fills === 'play' ? Math.min(record?.held ?? 0, r.max) : Math.max(0, r.max - (record?.used ?? 0));
}

/** The effects that leave `left` uses or points, from none to the maximum. */
export function leaveUses(c: Character, r: ResourceSheet, left: number): Effect[] {
  const record = usesRecord(c, r);
  const path = ['characters', c.id, ...(r.item === undefined ? ['resources', r.stored ?? r.id] : ['inventory', r.item])];
  const field = r.fills === 'play' ? 'held' : 'used';
  const next = r.fills === 'play' ? left : r.max - left;
  const by = next - (record?.[field] ?? 0);
  if (by === 0) return [];
  return [record ? add([...path, field], by) : put(path, { used: 0, [field]: by }, undefined)];
}

/** What a rest empties: the counters filled in play that recover on it, and after a long one those the sheet lost. */
export function emptied(c: Character, sheet: DerivedSheet, kind: 'shortRest' | 'longRest'): Effect[] {
  const kept = new Set(kind === 'shortRest' ? Object.keys(c.resources).filter((id) => savedUnder(sheet, id)?.recovery !== 'short') : []);
  return Object.entries(c.resources)
    .toSorted(([x], [y]) => (x < y ? -1 : 1))
    .flatMap(([id, { held }]) => (held && !kept.has(id) ? [add(['characters', c.id, 'resources', id, 'held'], -held)] : []));
}

type WithSheet = (state: CampaignState, id: string, run: (c: Character, sheet: DerivedSheet) => HandlerResult) => HandlerResult;

export function counterHandlers(packs: RulesPacks, withSheet: WithSheet, limit: NonNullable<Handler['limit']>): Readonly<Record<string, Handler>> {
  const move = (change: (c: Character, r: ResourceSheet, left: number, amount: number) => HandlerResult): Handler => ({
    category: 'play',
    version: 1,
    limit,
    resolve: (state, args) => {
      const a = parseArgs(schema, args);
      return withSheet(state, a.character, (c, sheet) => {
        const r = sheet.resources.find((x) => x.id === counterAmong(packs.counter(a.resource), sheet.resources));
        return r ? change(c, r, usesLeft(c, r), a.amount) : refuse('noResource');
      });
    },
  });
  return {
    useResource: move((c, r, left, amount) => (amount > left ? refuse('noUsesLeft', { left }) : done(...leaveUses(c, r, left - amount)))),
    // At the maximum nothing changes, so a counter past it is not moved either.
    restoreResource: move((c, r, left, amount) => (left >= r.max ? done() : done(...leaveUses(c, r, Math.min(r.max, left + amount))))),
  };
}
