// What the DM grants besides what the character chose: where the sheet lists it, the level it counts, and what of it is
// outside the rules.
import type { DerivedSheet as EngineSheet, PackIndex } from 'srd-rules-engine';
import { kindOf } from '../packs/schema.ts';
import { meetsNeeds } from './srd-engine-choices.ts';
import type { DerivedSheet, RulesCharacter, RulesPacks, RulesWarning } from './types.ts';

interface Row {
  readonly level: number
  readonly features: readonly string[]
}

/** What the classes and subclasses of a character give at the levels it has. */
function givenByClasses(character: RulesCharacter, index: PackIndex): ReadonlySet<string> {
  const rows = (id: string | null): readonly Row[] => (id === null ? [] : ((index.get(id)?.data as { levels?: readonly Row[] } | undefined)?.levels ?? []));
  return new Set(character.classes.flatMap((c) => [...rows(c.class), ...rows(c.subclass)].filter((r) => r.level <= c.levels).flatMap((r) => r.features)));
}

/** The granted entries of a class or a subclass that the character's own levels do not give, of a character with live ids. */
export function outsideClasses(character: RulesCharacter, index: PackIndex): ReadonlySet<string> {
  const granted = character.granted ?? [];
  if (granted.length === 0) return new Set();
  const given = givenByClasses(character, index);
  return new Set(granted.filter((id) => {
    const data = index.get(id)?.data;
    return data !== undefined && (data['class'] !== undefined || data['subclass'] !== undefined) && !given.has(id);
  }));
}

/** The index with the entries of `outside` as of no class, so that they count the character's total level. */
export function withTotalLevel(index: PackIndex, outside: ReadonlySet<string>): PackIndex {
  const changed = [...outside].flatMap((id) => {
    const entry = index.get(id);
    if (!entry) return [];
    const { class: _class, subclass: _subclass, ...data } = entry.data;
    return [[id, { ...entry, data }] as const];
  });
  return changed.length === 0 ? index : new Map([...index, ...changed]);
}

/**
 * What the character holds, each granted entry in the list of its kind: the engine has those it has no entry for, and
 * features, among the traits. One no pack has is in no list; a warning names it.
 */
export function withGranted(sheet: EngineSheet, granted: readonly string[], packs: RulesPacks): Pick<DerivedSheet, 'features' | 'traits' | 'feats'> {
  const ids = new Set(granted);
  const list = (held: readonly string[], kind: string): string[] => [
    ...new Set([...held.filter((id) => !ids.has(id)), ...granted.filter((id) => kindOf(id) === kind && packs.resolve(id) !== null)]),
  ];
  return { features: list(sheet.features, 'feature'), traits: list(sheet.traits, 'trait'), feats: list(sheet.feats, 'feat') };
}

/** Grants the rules would not give: a feat whose prerequisites are not met, a class feature the classes do not give. */
export function grantedWarnings(sheet: EngineSheet, granted: readonly string[], outside: ReadonlySet<string>, index: PackIndex): RulesWarning[] {
  const held = new Set(sheet.held);
  return granted.flatMap((id): RulesWarning[] => {
    if (outside.has(id)) return [{ code: 'grantedOutsideClass', params: { id } }];
    const entry = index.get(id);
    return entry?.kind === 'feat' && !meetsNeeds(entry, sheet, held, index) ? [{ code: 'grantedPrerequisite', params: { id } }] : [];
  });
}
