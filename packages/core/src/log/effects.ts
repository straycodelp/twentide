// Effects: replay applies them and nothing else. Applying never clamps and never consults the rules;
// a `prev` that does not match the state means the log and the state have diverged, which is an error.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { EffectError } from './errors.ts';
import type { Effect, Path } from './types.ts';

export type Tree = Readonly<Record<string, unknown>>;

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);
const isRecord = (v: unknown): v is Tree => v !== null && typeof v === 'object' && !Array.isArray(v);
const show = (path: Path): string => JSON.stringify(path);

function checkPath(path: Path): void {
  if (path.length === 0) throw new EffectError('empty path');
  for (const segment of path) {
    if (typeof segment !== 'string' || segment === '' || FORBIDDEN.has(segment)) {
      throw new EffectError(`invalid path segment in ${show(path)}`);
    }
  }
}

type Update = (parent: Record<string, unknown>, key: string) => void;

/** A position in an array, written as the path writes it: no sign, no leading zero. */
const INDEX = /^(0|[1-9][0-9]*)$/;

/**
 * Returns a copy of `tree` with `update` applied to the member at `path`; only the touched branch is copied. A path may
 * pass through an element of an array by its index, to a member of that element; it never ends on an element, so an
 * array never grows, shrinks or has an element replaced by an effect.
 */
function updateAt(tree: Tree, path: Path, depth: number, update: Update): Tree {
  const key = path[depth] as string;
  const copy: Record<string, unknown> = { ...tree };
  if (depth === path.length - 1) {
    update(copy, key);
    return copy;
  }
  const child = Object.hasOwn(tree, key) ? tree[key] : undefined;
  if (Array.isArray(child)) copy[key] = updateInArray(child, path, depth + 1, update);
  else if (isRecord(child)) copy[key] = updateAt(child, path, depth + 1, update);
  else throw new EffectError(`no object at ${show(path.slice(0, depth + 1))}`);
  return copy;
}

function updateInArray(list: readonly unknown[], path: Path, depth: number, update: Update): unknown[] {
  const segment = path[depth] as string;
  const element = depth < path.length - 1 && INDEX.test(segment) ? list[Number(segment)] : undefined;
  if (!isRecord(element)) throw new EffectError(`no object in the array at ${show(path.slice(0, depth + 1))}`);
  const copy = [...list];
  copy[Number(segment)] = updateAt(element, path, depth + 1, update);
  return copy;
}

function applyOne(state: Tree, effect: Effect): Tree {
  checkPath(effect.path);
  return updateAt(state, effect.path, 0, (parent, key) => {
    const exists = Object.hasOwn(parent, key);
    const current = exists ? parent[key] : undefined;
    switch (effect.op) {
      case 'add': {
        const base = exists ? current : 0;
        if (typeof base !== 'number') throw new EffectError(`add to a non-counter at ${show(effect.path)}`);
        const sum = base + effect.by;
        if (!Number.isSafeInteger(sum)) throw new EffectError(`add leaves the safe integers at ${show(effect.path)}`);
        parent[key] = sum;
        return;
      }
      case 'set':
        if (!exists || !same(current, effect.prev)) throw new EffectError(`set: prev does not match at ${show(effect.path)}`);
        parent[key] = effect.value;
        return;
      case 'put':
        if (effect.prev === null ? exists : !exists || !same(current, effect.prev)) {
          throw new EffectError(`put: prev does not match at ${show(effect.path)}`);
        }
        parent[key] = effect.value;
        return;
      case 'drop':
        if (!exists || !same(current, effect.prev)) throw new EffectError(`drop: prev does not match at ${show(effect.path)}`);
        delete parent[key];
        return;
    }
  });
}

/** The state after `effects`, in order. The input is not modified. */
export function applyEffects(state: Tree, effects: readonly Effect[]): Record<string, unknown> {
  return effects.reduce(applyOne, state) as Record<string, unknown>;
}

function invert(effect: Effect): Effect {
  switch (effect.op) {
    case 'add':
      return { op: 'add', path: effect.path, by: -effect.by };
    case 'set':
      return { op: 'set', path: effect.path, value: effect.prev, prev: effect.value };
    case 'put':
      return effect.prev === null
        ? { op: 'drop', path: effect.path, prev: effect.value }
        : { op: 'put', path: effect.path, value: effect.prev, prev: effect.value };
    case 'drop':
      return { op: 'put', path: effect.path, value: effect.prev as Json, prev: null };
  }
}

/** The effects that undo `effects`, before any capping by the handler. */
export function invertEffects(effects: readonly Effect[]): Effect[] {
  return effects.map(invert).toReversed();
}
