// The file characters travel in from one campaign to another.
import * as v from 'valibot';
import { STATE_SCHEMA_VERSION } from '../state/migrations.ts';
import type { Character } from '../state/types.ts';
import { detach, readCarried, type CarriedCharacter } from './carried.ts';

/** Written today; the files of the formats before it are still read. 2: a character may have `experience`, which a program of format 1 would take for damage. */
export const EXPORT_FORMAT = 2;
const READABLE_FORMATS = [1, EXPORT_FORMAT] as const;
export const EXPORT_SUFFIX = '.twentide.json';
/** The largest file worth reading, in bytes. */
export const MAX_EXPORT_BYTES = 10 * 1024 * 1024;
const MAX_CHARACTERS = 100;

export interface CharacterFile {
  readonly kind: 'export'
  readonly format: typeof EXPORT_FORMAT
  /** The format of the state the characters are written in. */
  readonly sv: number
  readonly characters: readonly CarriedCharacter[]
}

/**
 * Why a file holds no characters to import. `pack`: it is a content pack. `newer`: a newer program wrote it.
 * `damaged`: it is an export, and what it holds is not a character.
 */
export type CharacterFileProblem = 'notExport' | 'pack' | 'newer' | 'damaged';

export type ReadCharacterFile =
  | { readonly problem: null, readonly sv: number, readonly characters: readonly CarriedCharacter[] }
  | { readonly problem: CharacterFileProblem };

const version = v.pipe(v.number(), v.integer(), v.minValue(1));
const head = v.looseObject({ kind: v.literal('export'), format: version, sv: version });
const body = v.strictObject({ kind: v.literal('export'), format: v.picklist(READABLE_FORMATS), sv: version, characters: v.pipe(v.array(v.unknown()), v.minLength(1), v.maxLength(MAX_CHARACTERS)) });

export const characterFile = (characters: readonly Character[]): CharacterFile => ({
  kind: 'export',
  format: EXPORT_FORMAT,
  sv: STATE_SCHEMA_VERSION,
  characters: characters.map(detach),
});

/** `The Grey Fox` in `the-grey-fox.twentide.json`. */
export function characterFileName(name: string): string {
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'character'}${EXPORT_SUFFIX}`;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/** The characters in the text of a file, in today's format. */
export function readCharacterFile(text: string): ReadCharacterFile {
  const json = parsed(text);
  if (v.is(v.looseObject({ kind: v.literal('pack') }), json)) return { problem: 'pack' };
  if (!v.is(head, json)) return { problem: 'notExport' };
  if (json.format > EXPORT_FORMAT || json.sv > STATE_SCHEMA_VERSION) return { problem: 'newer' };
  const file = v.safeParse(body, json);
  if (!file.success) return { problem: 'damaged' };
  const characters = file.output.characters.map((c) => readCarried(c, json.sv));
  if (characters.some((c) => c === null)) return { problem: 'damaged' };
  return { problem: null, sv: STATE_SCHEMA_VERSION, characters: characters.filter((c) => c !== null) };
}
