// Effect builders. `prev` comes from the handler's state, so replay can check it.
import type { Json } from '../encoding/json.ts';
import type { Effect, Path, Reason } from '../log/types.ts';
import type { HandlerResult } from '../pipeline/types.ts';

export const add = (path: Path, by: number): Effect => ({ op: 'add', path, by });

export const set = (path: Path, value: unknown, prev: unknown): Effect => ({ op: 'set', path, value: value as Json, prev: prev as Json });

/** Adds or replaces a member of a record; `prev` is null when it was not there. */
export const put = (path: Path, value: unknown, prev: unknown): Effect => ({ op: 'put', path, value: value as Json, prev: (prev ?? null) as Json | null });

export const drop = (path: Path, prev: unknown): Effect => ({ op: 'drop', path, prev: prev as Json });

export const refuse = (code: string, params?: Reason['params']): HandlerResult => ({ reject: [params ? { code, params } : { code }] });

export const done = (...effects: Effect[]): HandlerResult => ({ effects });

/** A record's own member, so that a key such as `constructor` finds nothing. */
export const own = <T>(record: Readonly<Record<string, T>>, id: string): T | undefined =>
  Object.hasOwn(record, id) ? record[id] : undefined;
