// What in effect on a character adds its own effects to the sheet: an entry the character already holds counts there once,
// and one put on them by somebody else gives its effects, not its uses or its choices, with the numbers of who gives it.
import type { Effect as EngineEffect, PackIndex } from 'srd-rules-engine';
import { evaluateRequirements, requirementWords } from 'srd-rules-engine/engine/requirements';
import type { AbilityKey, DerivedSheet, Given, RulesCharacter } from './types.ts';

/** Kinds a character holds, which another may put on them (an aura). */
const HELD_KINDS: ReadonlySet<string> = new Set(['feature', 'trait', 'feat']);
/** What belongs to who holds the entry. */
const HOLDERS_ONLY: ReadonlySet<string> = new Set(['uses', 'spends', 'choice']);
/** `[level:5]`, of the character, or `[level:paladin:5]`, of a class by its slug. */
const LEVEL_WORD = /^\[level:(?:([^:\]]+):)?(\d+)\]$/;

type Entry = NonNullable<ReturnType<PackIndex['get']>>;
type When = Extract<EngineEffect, { type: 'when' }>;
/** The live id an id stands for, or null. */
type Resolve = (id: string) => string | null;
type Levels = Readonly<Record<string, number>>;

const slugOf = (id: string): string => id.slice(id.indexOf('/') + 1);
const bonusOf = (e: EngineEffect) => (e.type === 'modifier' || e.type === 'damageReduction' ? e : null);
const minLevelOf = (e: EngineEffect): number | undefined => ('minLevel' in e ? e.minLevel : undefined);
const asksLevels = (e: When): boolean => requirementWords(e.requires).every((word) => LEVEL_WORD.test(word));

const lentEffects = (effects: readonly EngineEffect[]): EngineEffect[] =>
  effects.flatMap((e): EngineEffect[] => {
    if (HOLDERS_ONLY.has(e.type)) return [];
    return e.type === 'when' ? [{ ...e, effects: lentEffects(e.effects) }] : [e];
  });

/** The class whose levels `minLevel` reads, when a class or a subclass gives the entry. */
function classOf(entry: Entry, index: PackIndex, resolve: Resolve): string | null {
  const { class: cls, subclass } = entry.data;
  if (typeof cls === 'string') return resolve(cls) ?? cls;
  return typeof subclass === 'string' ? (index.get(resolve(subclass) ?? subclass)?.parent ?? null) : null;
}

interface Asked {
  level: boolean
  readonly classes: Set<string>
  proficiency: boolean
  readonly modifiers: Set<AbilityKey>
  /** A requirement is judged by who gives it, even when it asks for no number. */
  gated: boolean
}

/** Adds to `asked` what `effects` read from who gives them; `levels` tells the giver's classes. */
function collect(effects: readonly EngineEffect[], owner: string | null, levels: Levels, asked: Asked): Asked {
  for (const e of effects) {
    if (HOLDERS_ONLY.has(e.type)) continue;
    if (e.type === 'when') {
      asked.gated = true;
      if (!asksLevels(e)) continue;
      for (const word of requirementWords(e.requires)) {
        const slug = LEVEL_WORD.exec(word)?.[1];
        if (slug === undefined) asked.level = true;
        else for (const cls of Object.keys(levels)) if (slugOf(cls) === slug) asked.classes.add(cls);
      }
      collect(e.effects, owner, levels, asked);
      continue;
    }
    if (minLevelOf(e) !== undefined) {
      if (owner === null) asked.level = true;
      else asked.classes.add(owner);
    }
    const plus = bonusOf(e)?.plus;
    if (plus === 'proficiency') asked.proficiency = true;
    else if (plus !== undefined) asked.modifiers.add(plus);
  }
  return asked;
}

/** Who gives an entry: the choices and the sheet. */
export interface Giver {
  readonly character: RulesCharacter
  readonly sheet: DerivedSheet
  /** What they were granted outside their classes: it counts their total level. */
  readonly outside: ReadonlySet<string>
}

/**
 * The numbers of who gives `id` that its effects read: null when no character gives it, undefined when they read none.
 * The sheet is asked for only when there is something to read.
 */
export function givenBy(index: PackIndex, resolve: Resolve, id: string, giver: (() => Giver) | null): Given | null | undefined {
  const entry = index.get(id);
  if (!entry) return undefined;
  const owner = classOf(entry, index, resolve);
  const reads = (levels: Levels): Asked => collect(entry.effects, owner, levels, { level: false, classes: new Set(), proficiency: false, modifiers: new Set(), gated: false });
  const any = reads({});
  if (!any.gated && !any.level && !any.proficiency && any.classes.size === 0 && any.modifiers.size === 0) return undefined;
  if (giver === null) return null;

  const { character, sheet, outside } = giver();
  const levels = Object.fromEntries(character.classes.map((c) => [resolve(c.class) ?? c.class, c.levels]));
  // What a subclass gives counts the levels of the class it was taken with, as on the giver's own sheet.
  const { subclass } = entry.data;
  const taken = typeof subclass === 'string' ? character.classes.find((c) => c.subclass !== null && resolve(c.subclass) === resolve(subclass)) : undefined;
  const asked = reads(levels);
  const levelIn = (cls: string): number => (cls === owner && outside.has(id) ? sheet.level : undefined) ?? (cls === owner ? taken?.levels : undefined) ?? levels[cls] ?? 0;
  return {
    ...(asked.level && { level: sheet.level }),
    ...(asked.classes.size > 0 && { classLevels: Object.fromEntries([...asked.classes].toSorted().map((cls) => [cls, levelIn(cls)])) }),
    ...(asked.proficiency && { proficiency: sheet.proficiencyBonus }),
    ...(asked.modifiers.size > 0 && { modifiers: Object.fromEntries([...asked.modifiers].toSorted().map((a) => [a, sheet.abilityModifiers[a]])) }),
  };
}

/** A bonus with its number in place of what it reads, or the effect as it is. */
function fixed(e: EngineEffect, given: Given): EngineEffect {
  const add = (plus: AbilityKey | 'proficiency' | undefined): number => (plus === undefined ? 0 : ((plus === 'proficiency' ? given.proficiency : given.modifiers?.[plus]) ?? 0));
  if (e.type === 'modifier') {
    const { plus, min, ...rest } = e;
    return { ...rest, value: Math.max(min ?? -Infinity, e.value + add(plus)) };
  }
  if (e.type === 'damageReduction') {
    const { plus, ...rest } = e;
    return { ...rest, value: e.value + add(plus) };
  }
  return e;
}

/** The effects with the numbers of who gives them, by their place in the entry, without those that do not apply. */
function withNumbers(effects: readonly EngineEffect[], owner: string | null, given: Given, resolve: Resolve, place = ''): [string, EngineEffect][] {
  const classLevels = Object.entries(given.classLevels ?? {}).map(([cls, level]) => [resolve(cls) ?? cls, level] as const);
  const levelOf = (is: (cls: string) => boolean): number => classLevels.find(([cls]) => is(cls))?.[1] ?? 0;
  const holds = (word: string): boolean => {
    const [, slug, level] = LEVEL_WORD.exec(word) ?? [];
    return (slug === undefined ? (given.level ?? 0) : levelOf((cls) => slugOf(cls) === slug)) >= Number(level);
  };
  return effects.flatMap((e, i): [string, EngineEffect][] => {
    const here = `${place}${i}`;
    if (HOLDERS_ONLY.has(e.type)) return [[here, e]];
    if (e.type === 'when') {
      return asksLevels(e) && evaluateRequirements(e.requires, holds) ? withNumbers(e.effects, owner, given, resolve, `${here}.`) : [];
    }
    const from = minLevelOf(e);
    if (from === undefined) return [[here, fixed(e, given)]];
    if ((owner === null ? (given.level ?? 0) : levelOf((cls) => cls === owner)) < from) return [];
    const { minLevel: _reached, ...rest } = e as EngineEffect & { minLevel?: number };
    return [[here, fixed(rest as EngineEffect, given)]];
  });
}

/** The same entry from several givers counts once, each of its bonuses with the highest number. */
function strongest(lists: readonly (readonly [string, EngineEffect])[][]): EngineEffect[] {
  const best = new Map<string, EngineEffect>();
  for (const [place, e] of lists.flat()) {
    const before = best.get(place);
    if (before === undefined || (bonusOf(e)?.value ?? 0) > (bonusOf(before)?.value ?? 0)) best.set(place, e);
  }
  return [...best.values()];
}

/** An entry in effect, with the numbers of who gives it; without them it reads those of who has it. */
export interface Lent {
  readonly id: string
  readonly given?: Given | null | undefined
}

/** The index with the entries of `lent`, which the character does not hold, as they count for them. */
export function withLent(index: PackIndex, lent: readonly Lent[], resolve: Resolve): PackIndex {
  const changed = [...new Set(lent.map((l) => l.id))].flatMap((id) => {
    const puts = lent.filter((l) => l.id === id);
    const entry = index.get(id);
    if (!entry) return [];
    const givens = puts.flatMap(({ given }) => (given === undefined ? [] : [given ?? {}]));
    const held = HELD_KINDS.has(entry.kind);
    const live = givens.length < puts.length;
    if (live && !held) return [];
    const owner = classOf(entry, index, resolve);
    const effects = live ? entry.effects : strongest(givens.map((given) => withNumbers(entry.effects, owner, given, resolve)));
    return [[id, { ...entry, effects: held ? lentEffects(effects) : effects }] as const];
  });
  return changed.length === 0 ? index : new Map([...index, ...changed]);
}
