// What is still to choose, from the engine's open choices, in our sheet's terms.
import { checkNeeds, classesNeedingSubclass, needsOf, type Character, type DerivedSheet as EngineSheet, type PackIndex, type PendingChoice } from 'srd-rules-engine';
import { heldOutsideChoice } from 'srd-rules-engine/engine/spellsHeld';
import type { ChoiceOption, ChoiceSheet, ContentId, ImprovementsSheet, RulesPacks } from './types.ts';

/** `kind/slug` to an entry id, for what the engine names by slug (a skill, a language, a tool). */
export type SlugIds = ReadonlyMap<string, string>;

/** The kinds of entry a slug of each proficiency category can be, in order. */
const CATEGORY_KINDS: Readonly<Record<string, readonly string[]>> = {
  skill: ['skill'],
  tool: ['item', 'proficiency'],
  weapon: ['proficiency', 'item'],
  armor: ['proficiency', 'item'],
  language: ['language'],
};

const bySlug = (slugs: SlugIds, kinds: readonly string[], slug: string): string | null =>
  kinds.map((k) => slugs.get(`${k}/${slug}`)).find((id) => id !== undefined) ?? null;

/** The entry that names an option, when one does: an id itself, `skill:<slug>`, a bare skill or a language slug. */
function entryOf(option: string, grants: PendingChoice['grants'], packs: RulesPacks, slugs: SlugIds): ContentId | null {
  if (grants === 'abilityBonus' || grants === 'spellAbility' || grants === 'size') return null;
  const [category, slug] = option.split(':');
  if (slug !== undefined && category !== undefined && Object.hasOwn(CATEGORY_KINDS, category)) return bySlug(slugs, CATEGORY_KINDS[category] ?? [], slug);
  if (slug !== undefined) return packs.resolve(option);
  if (grants === 'language') return bySlug(slugs, ['language'], option);
  if (grants === 'expertise') return bySlug(slugs, ['skill', 'item', 'proficiency'], option);
  return null;
}

function choiceOf(sheet: EngineSheet, c: PendingChoice, index: PackIndex, packs: RulesPacks, slugs: SlugIds): ChoiceSheet[] {
  const { grants } = c;
  // It comes from the engine's `abilityIncrease`, which our format does not have: a background offers plain choices.
  if (grants === 'increaseWay') return [];
  const option = (value: string, met: boolean): ChoiceOption => ({ value, entry: entryOf(value, grants, packs, slugs), met });
  const options: ChoiceOption[] = [...c.options.map((v) => option(v, c.needs?.[v]?.met ?? true)), ...(c.outside ?? []).map((v) => option(v, false))];
  const had = heldOutsideChoice(sheet, index, c);
  const held = c.options.filter((id) => had.has(id));
  return [{ key: c.key, source: c.source, grants, choose: c.choose, value: c.value ?? null, options, selected: [...c.selected], held, remaining: c.remaining }];
}

export const choicesOf = (sheet: EngineSheet, index: PackIndex, packs: RulesPacks, slugs: SlugIds): ChoiceSheet[] => sheet.choices.flatMap((c) => choiceOf(sheet, c, index, packs, slugs));

type IndexEntry = NonNullable<ReturnType<PackIndex['get']>>;

const slugOf = (id: string): string => id.slice(id.lastIndexOf('/') + 1);
const nameSlug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Whether the prerequisites of a feat are met, and a feature of the name it asks for (`Fighting Style`) held. */
export function meetsNeeds(entry: IndexEntry, sheet: EngineSheet, held: ReadonlySet<string>, index: PackIndex): boolean {
  const data = entry.data as { featureNamed?: unknown };
  if (typeof data.featureNamed === 'string') {
    const wanted = nameSlug(data.featureNamed);
    if (!sheet.features.some((f) => slugOf(f) === wanted || slugOf(f).endsWith(`-${wanted}`))) return false;
  }
  const scores = Object.fromEntries(Object.entries(sheet.abilities).map(([k, a]) => [k, a.score]));
  return checkNeeds(needsOf(entry), { level: sheet.level, held, scores }, (id) => index.has(id)).met;
}

/** Whether a feat can be taken for an improvement: not the improvement itself, nor one taken, unless it repeats. */
function canTake(entry: IndexEntry, sheet: EngineSheet, held: ReadonlySet<string>, index: PackIndex): boolean {
  const data = entry.data as { builtIn?: unknown, repeatable?: unknown };
  if (data.builtIn === true) return false;
  if (sheet.feats.includes(entry.id) && data.repeatable !== true) return false;
  return meetsNeeds(entry, sheet, held, index);
}

export function improvementsOf(sheet: EngineSheet, index: PackIndex): ImprovementsSheet {
  const held = new Set(sheet.held);
  const feats = [...index.values()].filter((e) => e.kind === 'feat' && canTake(e, sheet, held, index)).map((e) => e.id);
  return { available: sheet.asi.available, used: sheet.asi.used, feats };
}

export const subclassDueOf = (character: Character, index: PackIndex): ContentId[] => classesNeedingSubclass(character, index);
