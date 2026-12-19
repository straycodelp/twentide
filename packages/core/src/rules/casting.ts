// What an entry says about casting: the spells its counters cast (`data.casts`), and whether it is used in the
// casting of a spell (`data.withSpell`, Metamagic).
import * as v from 'valibot';
import { RulesError, type ContentId } from './types.ts';

interface PackEntry {
  readonly id: string;
  readonly data?: Readonly<Record<string, unknown>> | undefined;
}

const MAX_SPELLS = 100;

const castsSchema = v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(MAX_SPELLS));

export interface CastingIndex {
  /** The spells a counter casts, by the counter's id. */
  readonly casts: ReadonlyMap<string, readonly ContentId[]>;
  readonly withSpell: ReadonlySet<ContentId>;
}

const bad = (message: string): RulesError => new RulesError('bad-pack', message);

/** Reads every entry; `spellOf` is the live id of a spell, or null. Throws RulesError on a malformed one. */
export function indexCasting(entries: readonly PackEntry[], spellOf: (id: string) => ContentId | null, countersOf: (entry: PackEntry) => readonly string[]): CastingIndex {
  const casts = new Map<string, readonly ContentId[]>();
  const withSpell = new Set<ContentId>();
  for (const entry of entries) {
    const beside = entry.data?.['withSpell'];
    if (beside !== undefined && beside !== true) throw bad(`${entry.id}: data.withSpell is true or absent`);
    if (beside === true && entry.data?.['modes'] !== undefined) throw bad(`${entry.id}: data.withSpell is for a feature with no modes`);
    if (beside === true) withSpell.add(entry.id);

    if (entry.data?.['casts'] === undefined) continue;
    const parsed = v.safeParse(castsSchema, entry.data['casts']);
    if (!parsed.success) throw bad(`${entry.id}: data.casts: ${parsed.issues[0].message}`);
    const spells = parsed.output.map((id) => {
      const spell = spellOf(id);
      if (spell === null) throw bad(`${entry.id}: data.casts: ${id} is no spell of a loaded pack`);
      return spell;
    });
    const counters = new Set(countersOf(entry));
    if (counters.size === 0) throw bad(`${entry.id}: data.casts is for an entry that gives uses`);
    for (const id of counters) casts.set(id, [...new Set([...(casts.get(id) ?? []), ...spells])]);
  }
  return { casts, withSpell };
}
