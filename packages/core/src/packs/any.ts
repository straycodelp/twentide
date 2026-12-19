// A pack file of any format this build reads, told by its `format`.
import { PackError } from './errors.ts';
import { parsePack, type PackV1 } from './schema.ts';
import { parseContentPack, type ContentPack } from './v2/schema.ts';

export type AnyPack = PackV1 | ContentPack;

/** Validates untrusted pack JSON of either format. Throws PackError naming the first problems. */
export function parseAnyPack(input: unknown): AnyPack {
  const { kind, format } = (typeof input === 'object' && input !== null ? input : {}) as { readonly kind?: unknown, readonly format?: unknown };
  if (kind === 'pack' && typeof format === 'number' && Number.isInteger(format) && format > 2) throw new PackError('unsupported', `format ${format} is of a later program`);
  return format === 2 ? parseContentPack(input) : parsePack(input);
}
