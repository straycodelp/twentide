// The pack file of packs/FORMAT.md, format 2: everything in it is in our own format, and nothing unknown is
// skipped. Names that lead to other entries are checked when a pack is added (`references.ts`).
import * as v from 'valibot';
import { anyTexts, contentHeadFields, kindOf, parseWith, plainRecord, structureProblems } from '../schema.ts';
import { DATA_KINDS, dataProblems, TEXT_KINDS } from './data.ts';
import { effectSchema, effectsIn, type Effect } from './effects.ts';
import { actionProblems } from './monster.ts';
import { contentId, idOf, integer, strict } from './vocabulary.ts';

const maybe = v.optional;
const MAX_MODES = 10;
const MAX_ROUNDS = 14_400;
const MAX_MADE = 100;

const useSchema = v.pipe(
  strict({
    /** What its `option` entries are while they are on. */
    modes: maybe(
      strict({
        max: maybe(integer(1, MAX_MODES)),
        duration: maybe(strict({ rounds: integer(1, MAX_ROUNDS), at: v.picklist(['start', 'end']) })),
        lasts: maybe(v.picklist(['shortRest', 'longRest', 'removed'])),
        pays: maybe(v.picklist(['always', 'start', 'change'])),
        freeChangeWith: maybe(contentId),
      }),
    ),
    /** Used in the casting of a spell, with its cost (Metamagic). */
    withSpell: maybe(v.literal(true)),
    /** Items it puts in the inventory until a rest, each for its cost. */
    makes: maybe(
      strict({
        items: v.pipe(v.array(idOf('item')), v.minLength(1), v.maxLength(MAX_MADE)),
        lasts: maybe(v.picklist(['shortRest', 'longRest'])),
        /** A spell slot of this level or higher makes one too. */
        slot: maybe(integer(1, 9)),
      }),
    ),
    /** Gives Heroic Inspiration by itself: at a long rest, or at the start of the turn. */
    inspiration: maybe(v.picklist(['longRest', 'turnStart'])),
  }),
  v.check((use) => use.modes === undefined || use.withSpell === undefined, 'withSpell is for a feature with no modes'),
  v.check((use) => use.makes === undefined || (use.modes === undefined && use.withSpell === undefined), 'makes is for a feature with no modes and no withSpell'),
);
export type Use = v.InferOutput<typeof useSchema>;

const json = plainRecord(v.string(), v.unknown());
const entryFields = {
  parent: maybe(contentId),
  visibility: maybe(v.literal('dm')),
  /** The facts of the kind (`data.ts`); absent on an entry that is only text. */
  data: maybe(json),
  effects: maybe(v.array(effectSchema)),
  use: maybe(useSchema),
  media: maybe(v.array(v.string())),
};
const kind = v.pipe(v.string(), v.check((k) => DATA_KINDS.includes(k) || TEXT_KINDS.includes(k), 'not a kind of entry'));

const entrySchema = strict({ kind, text: anyTexts, ...entryFields });
const extensionSchema = strict({ kind: maybe(kind), text: maybe(anyTexts), ...entryFields });

export type ContentEntry = v.InferOutput<typeof entrySchema>;
export type ContentExtension = v.InferOutput<typeof extensionSchema>;

/** Only the charges of an item are rolled for: those of a feature come back whole. */
const effectProblems = (kindOfEntry: string, effects: readonly Effect[] = []): string[] =>
  kindOfEntry !== 'item' && effectsIn(effects).some((e) => e.type === 'uses' && e.regains !== undefined) ? ['effects: regains is for an item'] : [];

function entryProblems(entry: ContentEntry): string[] {
  const wrong = effectProblems(entry.kind, entry.effects);
  if (entry.data === undefined || wrong.length > 0) return wrong;
  const facts = dataProblems(entry.kind, entry.data);
  if (entry.kind !== 'monster' || facts.length > 0) return facts;
  return actionProblems(entry.data, [...new Set(Object.values(entry.text).flatMap((text) => Object.keys(text)))]);
}

const packSchema = v.pipe(
  v.strictObject({
    format: v.literal(2),
    id: v.pipe(v.string(), v.regex(/^[a-z0-9]+$/, 'a pack id is lowercase letters and digits')),
    ...contentHeadFields,
    entries: plainRecord(contentId, entrySchema),
    extends: maybe(plainRecord(contentId, extensionSchema)),
    aliases: maybe(plainRecord(contentId, contentId)),
  }),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const pack = dataset.value;
    const required = new Set((pack.requires ?? []).map((r) => r.id));
    const entries = Object.entries(pack.entries).flatMap(([id, e]) => entryProblems(e).map((problem) => `${id}: ${problem}`));
    const extensions = Object.entries(pack.extends ?? {}).flatMap(([id, e]) => {
      const owner = id.slice(0, id.indexOf(':'));
      return [
        ...(owner === pack.id ? ["the entry is the pack's own"] : []),
        ...(owner !== pack.id && !required.has(owner) ? [`an entry of ${owner}, which the pack does not require`] : []),
        ...(e.kind !== undefined && e.kind !== kindOf(id) ? [`the entry is a ${kindOf(id)}`] : []),
        ...(e.data === undefined ? [] : dataProblems(kindOf(id), e.data, true)),
        ...effectProblems(kindOf(id), e.effects),
      ].map((problem) => `extends ${id}: ${problem}`);
    });
    for (const message of [...structureProblems(pack), ...entries, ...extensions]) addIssue({ message });
  }),
);

export type ContentPack = v.InferOutput<typeof packSchema>;

/** An entry with none of these is shown, not computed. */
export const isComputed = (entry: Pick<ContentExtension, 'data' | 'effects' | 'use'>): boolean =>
  entry.data !== undefined || entry.effects !== undefined || entry.use !== undefined;

/** Validates untrusted JSON as a format 2 pack by itself. Throws PackError naming the first problems. */
export const parseContentPack = (input: unknown): ContentPack => parseWith(packSchema, input);
