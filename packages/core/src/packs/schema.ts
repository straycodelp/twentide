// The pack file, format 1, validated strictly: unknown fields are refused, because the file is hashed
// and pinned by campaigns, and a field one build ignores must not be silently dropped by another.
import * as v from 'valibot';
import { assertJson } from '../encoding/json.ts';
import { EncodingError } from '../errors.ts';
import { PackError } from './errors.ts';

export const LANGS = ['en', 'it'] as const;
export type Lang = (typeof LANGS)[number];

export const PACK_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// `pack:kind/slug`, as the engine's ids. In this format the pack prefix may have hyphens.
const CONTENT_ID = /^[a-z0-9]+(-[a-z0-9]+)*:[a-z]+\/[a-z0-9]+(-+[a-z0-9]+)*$/;
export const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/**
 * A record that is an object, not a list. valibot accepts an array where a record is expected and rebuilds it as an
 * empty object, so the input is checked before the record is built.
 */
export const plainRecord = <K extends v.GenericSchema<string>, V extends v.GenericSchema>(key: K, value: V) =>
  v.pipe(
    v.custom<Record<string, unknown>>(
      (input) => typeof input === 'object' && input !== null && !Array.isArray(input),
      'expected an object',
    ),
    v.record(key, value),
  );

/** The kind in `pack:kind/slug`. */
export const kindOf = (id: string): string => id.slice(id.indexOf(':') + 1, id.indexOf('/'));

const contentId = v.pipe(v.string(), v.regex(CONTENT_ID, 'not a content id (`pack:kind/slug`)'));
const lang = v.picklist(LANGS);
/** A language as a page or a browser names it: `en`, `pt-BR`. */
const anyLang = v.pipe(v.string(), v.regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'not the code of a language (`en`, `pt-BR`)'));

/** The texts of one language: flat keys, relative to the entry (`name`, `desc`, `actions.1.name`...). */
const entryText = plainRecord(v.string(), v.string());
const texts = v.strictObject({ en: v.optional(entryText), it: v.optional(entryText) });
/** The texts of an entry in any language, by its code. */
export const anyTexts = plainRecord(anyLang, entryText);
const json = plainRecord(v.string(), v.unknown());

const entrySchema = v.strictObject({
  kind: v.pipe(v.string(), v.regex(/^[a-z]+$/, 'a kind is lowercase letters')),
  parent: v.optional(contentId),
  visibility: v.optional(v.literal('dm')),
  text: texts,
  data: json,
  rules: v.optional(json),
  media: v.optional(v.array(v.string())),
});

const extensionSchema = v.strictObject({
  kind: v.optional(entrySchema.entries.kind),
  parent: v.optional(contentId),
  visibility: v.optional(v.literal('dm')),
  text: v.optional(texts),
  data: v.optional(json),
  rules: v.optional(json),
  media: v.optional(v.array(v.string())),
});

/** What a pack says of itself, in every format. */
const headFields = {
  /** What the file is, so that its name does not matter. */
  kind: v.literal('pack'),
  version: v.pipe(v.string(), v.regex(SEMVER, 'not a semantic version')),
  title: plainRecord(lang, v.string()),
  licence: v.pipe(v.string(), v.minLength(1)),
  attribution: v.optional(v.string()),
  visibility: v.picklist(['players', 'dm']),
  languages: v.pipe(v.array(lang), v.minLength(1)),
  requires: v.optional(v.array(v.strictObject({ id: v.string(), version: v.string() }))),
};

const MAX_AUTHORS = 20;
const MAX_NAME = 100;
const MAX_URL = 500;
const MAX_ABOUT = 2000;
const line = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_NAME));

/** What a pack of our own format says of itself: texts in any language, and who wrote it. */
export const contentHeadFields = {
  ...headFields,
  title: plainRecord(anyLang, v.string()),
  languages: v.pipe(v.array(anyLang), v.minLength(1)),
  authors: v.optional(v.pipe(v.array(line), v.minLength(1), v.maxLength(MAX_AUTHORS))),
  /** Where the pack is published. */
  url: v.optional(v.pipe(v.string(), v.maxLength(MAX_URL), v.url('not an address'), v.startsWith('https://', 'not an https address'))),
  description: v.optional(plainRecord(anyLang, v.pipe(v.string(), v.maxLength(MAX_ABOUT)))),
};

interface Structure {
  readonly id: string;
  readonly languages: readonly string[];
  readonly entries: Readonly<Record<string, { readonly kind: string; readonly parent?: string | undefined; readonly text: object }>>;
  readonly aliases?: Readonly<Record<string, string>> | undefined;
}

/** What is wrong, in any format, in the ids, the languages, the parents and the aliases of a pack. */
export function structureProblems(pack: Structure): string[] {
  const entries = Object.entries(pack.entries).flatMap(([id, entry]) => {
    const parent = entry.parent;
    return [
      ...(id.startsWith(`${pack.id}:`) ? [] : [`${id}: the id does not start with the pack id ${pack.id}`]),
      ...(kindOf(id) === entry.kind ? [] : [`${id}: the id names another kind than ${entry.kind}`]),
      ...Object.keys(entry.text).flatMap((code) => (pack.languages.includes(code) ? [] : [`${id}: text in ${code}, which the pack does not declare`])),
      ...(parent?.startsWith(`${pack.id}:`) && !(parent in pack.entries) ? [`${id}: parent ${parent} is not in the pack`] : []),
    ];
  });
  const aliases = Object.entries(pack.aliases ?? {}).flatMap(([from, to]) => [
    // A pack retires only its own ids: otherwise it could take over another pack's entries.
    ...(from.startsWith(`${pack.id}:`) ? [] : [`alias ${from}: a pack can retire only its own ids`]),
    ...(from in pack.entries ? [`alias ${from}: the id is still an entry of the pack`] : []),
    ...(kindOf(from) === kindOf(to) ? [] : [`alias ${from}: points to another kind (${to})`]),
    // Inside the pack the target is an entry, never another alias, so resolving takes one step.
    ...(to.startsWith(`${pack.id}:`) && !(to in pack.entries) ? [`alias ${from}: ${to} is not an entry of the pack`] : []),
  ]);
  return [...entries, ...aliases];
}

const packSchema = v.pipe(
  v.strictObject({
    format: v.literal(1),
    id: v.pipe(v.string(), v.regex(PACK_ID, 'a pack id is lowercase letters, digits and hyphens')),
    ...headFields,
    /** Declares that the pack carries rules. Any name is read: saved packs name the engine in different ways. */
    engine: v.optional(v.strictObject({ name: v.string(), format: v.string() })),
    entries: plainRecord(contentId, entrySchema),
    extends: v.optional(plainRecord(contentId, extensionSchema)),
    /** Retired ids of this pack and what replaces them: an id never stops working. */
    aliases: v.optional(plainRecord(contentId, contentId)),
  }),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const pack = dataset.value;
    const issue = (message: string) => addIssue({ message });
    structureProblems(pack).forEach(issue);
    const required = new Set((pack.requires ?? []).map((r) => r.id));
    for (const [id, extension] of Object.entries(pack.extends ?? {})) {
      // Rules for another pack's entry depend on that pack: it is required, so it cannot be removed under them.
      const owner = id.slice(0, id.indexOf(':'));
      const computed = extension.data !== undefined || extension.rules !== undefined;
      if (computed && owner !== pack.id && !required.has(owner)) issue(`extends ${id}: data or rules for an entry of ${owner}, which the pack does not require`);
    }
  }),
);

export type PackV1 = v.InferOutput<typeof packSchema>;
export type PackV1Entry = PackV1['entries'][string];

/** The path and the message of each problem valibot found. */
export const describeIssues = (issues: readonly v.BaseIssue<unknown>[]): string[] =>
  issues.map((issue) => {
    const path = (issue.path ?? []).map((p) => String(p.key)).join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  });

const SHOWN_PROBLEMS = 5;

/** Validates untrusted JSON with a pack schema. Throws PackError naming the first problems. */
export function parseWith<T>(schema: v.GenericSchema<unknown, T>, input: unknown): T {
  const result = v.safeParse(schema, input);
  if (!result.success) throw new PackError('format', `not a pack: ${describeIssues(result.issues).slice(0, SHOWN_PROBLEMS).join('; ')}`);
  try {
    assertJson(result.output);
  } catch (error) {
    if (error instanceof EncodingError) throw new PackError('format', `not a pack: ${error.message}`);
    throw error;
  }
  return result.output;
}

/** Validates untrusted pack JSON. Throws PackError naming the first problems. */
export function parsePack(input: unknown): PackV1 {
  return parseWith(packSchema, input);
}
