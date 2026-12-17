// A fact of an older format, as today's format would have recorded it: what an undo inverts.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { applyEffects, type Tree } from '../log/effects.ts';
import { EffectError } from '../log/errors.ts';
import type { Effect, Fact, Path } from '../log/types.ts';
import { replay, type Replayed } from './apply.ts';
import { migrateState, STATE_SCHEMA_VERSION } from './migrations.ts';

const isRecord = (v: unknown): v is Tree => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => canonicalJson(a as Json) === canonicalJson(b as Json);
const startsWith = (path: Path, start: Path): boolean => start.length <= path.length && start.every((segment, i) => segment === path[i]);

/** The state in today's format, without what replay itself writes. */
function today({ state, sv }: Replayed): Tree {
  const { pending: _pending, ...rest } = migrateState(state, sv);
  return rest;
}

function reaches(before: Tree, effects: readonly Effect[], after: Tree): boolean {
  try {
    return same(applyEffects(before, effects), after);
  } catch (error) {
    if (error instanceof EffectError) return false;
    throw error;
  }
}

/** Whether the change of the number at `path` by `by` was counted, not written: a counter may have moved to another path. */
function counted(effects: readonly Effect[], path: Path, by: number): boolean {
  if (effects.some((e) => e.op !== 'add' && startsWith(path, e.path))) return false;
  return effects.some((e) => e.op === 'add' && (e.by === by || (e.path.length === path.length && startsWith(path, e.path))));
}

/** The effects that turn `before` into `after`. */
function difference(before: Tree, after: Tree, original: readonly Effect[], at: Path = []): Effect[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].toSorted();
  return keys.flatMap((key): Effect[] => {
    const path = [...at, key];
    const was = before[key];
    const is = after[key];
    if (!Object.hasOwn(after, key)) return [{ op: 'drop', path, prev: was as Json }];
    if (isRecord(was) && isRecord(is)) return difference(was, is, original, path);
    const existed = Object.hasOwn(before, key);
    if (existed && same(was, is)) return [];
    if (typeof is === 'number' && (!existed || typeof was === 'number')) {
      const by = is - (existed ? (was as number) : 0);
      if (counted(original, path, by)) return [{ op: 'add', path, by }];
    }
    return [existed ? { op: 'set', path, value: is as Json, prev: was as Json } : { op: 'put', path, value: is as Json, prev: null }];
  });
}

/** `fact` in today's format. `before` is the replay of everything the log holds before it. */
export function convertFact(before: Replayed, fact: Fact): Fact {
  if (fact.sv === STATE_SCHEMA_VERSION) return fact;
  const from = today(before);
  const to = today(replay(before, [fact]));
  const effects = reaches(from, fact.effects, to) ? fact.effects : difference(from, to, fact.effects);
  return { ...fact, sv: STATE_SCHEMA_VERSION, effects };
}
