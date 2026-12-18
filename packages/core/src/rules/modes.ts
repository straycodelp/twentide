// The modes of a feature: `data.modes` on the feature, its `option` entries, and the counters that live with them.
import * as v from 'valibot';
import { RulesError, type ContentId, type ModesFacts } from './types.ts';

interface PackEntry {
  readonly id: string;
  readonly kind: string;
  readonly parent?: string | undefined;
  readonly data?: Readonly<Record<string, unknown>> | undefined;
}

type Resolve = (id: string) => string | null;

const MAX_MODES = 10;
const MAX_ROUNDS = 14_400;

const modesSchema = v.strictObject({
  max: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_MODES)), 1),
  duration: v.optional(
    v.nullable(v.strictObject({ rounds: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_ROUNDS)), at: v.picklist(['start', 'end']) })),
    null,
  ),
  lasts: v.optional(v.picklist(['shortRest', 'longRest', 'removed']), 'longRest'),
  pays: v.optional(v.picklist(['always', 'start', 'change']), 'always'),
  freeChangeWith: v.optional(v.string()),
});

export interface ModeIndex {
  /** The modes of a feature, by its live id. */
  readonly modes: ReadonlyMap<ContentId, ModesFacts>;
  /** The feature an option belongs to, by the option's live id. */
  readonly parents: ReadonlyMap<ContentId, ContentId>;
  /** The feature whose modes a counter lives with, by the counter's id. */
  readonly counters: ReadonlyMap<string, ContentId>;
}

const bad = (message: string): RulesError => new RulesError('bad-pack', message);

function modesOf(entry: PackEntry, options: readonly ContentId[], resolve: Resolve): ModesFacts {
  const parsed = v.safeParse(modesSchema, entry.data?.['modes']);
  if (!parsed.success) throw bad(`${entry.id}: data.modes: ${parsed.issues[0].message}`);
  const { freeChangeWith, ...facts } = parsed.output;
  const free = freeChangeWith === undefined ? null : resolve(freeChangeWith);
  if (freeChangeWith !== undefined && free === null) throw bad(`${entry.id}: data.modes: no loaded pack has ${freeChangeWith}`);
  return { ...facts, freeChangeWith: free, options };
}

/** Reads the modes of every entry; `countersOf` names the counters an entry gives. Throws RulesError on a malformed one. */
export function indexModes(entries: readonly PackEntry[], resolve: Resolve, countersOf: (entry: PackEntry) => readonly string[]): ModeIndex {
  const parents = new Map<ContentId, ContentId>();
  const options = new Map<ContentId, ContentId[]>();
  for (const entry of entries) {
    const parent = entry.kind === 'option' && entry.parent !== undefined ? resolve(entry.parent) : null;
    if (parent === null) continue;
    parents.set(entry.id, parent);
    options.set(parent, [...(options.get(parent) ?? []), entry.id]);
  }
  const modes = new Map(entries.flatMap((e) => (e.data?.['modes'] === undefined ? [] : [[e.id, modesOf(e, options.get(e.id) ?? [], resolve)] as const])));
  const counters = new Map<string, ContentId>();
  for (const entry of entries) {
    const named = entry.data?.['livesWith'];
    if (named === undefined) continue;
    const feature = typeof named === 'string' ? resolve(named) : null;
    if (feature === null || !modes.has(feature)) throw bad(`${entry.id}: data.livesWith names no feature with modes`);
    if (entry.data?.['fills'] !== 'play') throw bad(`${entry.id}: data.livesWith is for a counter filled in play`);
    for (const id of countersOf(entry)) counters.set(id, feature);
  }
  return { modes, parents, counters };
}
