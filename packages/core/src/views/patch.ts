// RFC 6902 diffs between two views of the same viewer. Both views are filtered, so patches leak nothing.
import jsonpatch, { type Operation } from 'fast-json-patch';
import { canonicalJson, type Json } from '../encoding/json.ts';
import type { View } from './types.ts';

export type JsonPatchOp =
  | { readonly op: 'add', readonly path: string, readonly value: unknown }
  | { readonly op: 'remove', readonly path: string }
  | { readonly op: 'replace', readonly path: string, readonly value: unknown };

/** The operations from `from` to `to`, or null when a full view is smaller (more than half the view). */
const size = (value: unknown): number => canonicalJson(value as Json).length;

export function diffViews(from: View, to: View): JsonPatchOp[] | null {
  if (from.kind !== to.kind) return null;
  const ops = jsonpatch.compare(from as object, to as object) as JsonPatchOp[];
  return size(ops) * 2 > size(to) ? null : ops;
}

/** `view` with `ops` applied; the input is not modified. */
export function applyViewPatch(view: View, ops: readonly JsonPatchOp[]): View {
  const copy = JSON.parse(canonicalJson(view as unknown as Json)) as View;
  return jsonpatch.applyPatch(copy, ops as Operation[], true, true).newDocument;
}
