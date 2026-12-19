// A pack file of any format this build reads, told by its `format`.
import { PackError } from './errors.ts';
import { parsePack, type TwentidePack } from './schema.ts';
import { parseContentPack, type ContentPack } from './v2/schema.ts';

export type AnyPack = TwentidePack | ContentPack;

/** Validates untrusted pack JSON of either format. Throws PackError naming the first problems. */
export function parseAnyPack(input: unknown): AnyPack {
  const format = typeof input === 'object' && input !== null ? (input as { readonly format?: unknown }).format : undefined;
  if (typeof format === 'number' && Number.isInteger(format) && format > 2) throw new PackError('unsupported', `format ${format} is of a later program`);
  return format === 2 ? parseContentPack(input) : parsePack(input);
}
