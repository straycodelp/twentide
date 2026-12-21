// Where each spell of a sheet comes from, and the one place it is listed.
import { costOf, usesLeft, type Character, type DerivedSheet, type GrantedSpellSheet, type ModesFacts, type ResourceSheet, type SpellcastingSheet } from '@twentide/core';

export type SpellSource =
  /** The class's subclass always prepares it. */
  | { readonly kind: 'always', readonly class: string, readonly subclass: string | null }
  /** Chosen among the class's spells; `counted` is false when the subclass gives it anyway, so the pick is free again. */
  | { readonly kind: 'picked', readonly class: string, readonly list: 'cantrips' | 'known' | 'prepared', readonly counted: boolean }
  /** A use of a feature casts it without a slot. */
  | { readonly kind: 'use', readonly resource: ResourceSheet, readonly left: number }
  /** Entries that give it; none when what gives it cannot be told. */
  | { readonly kind: 'granted', readonly from: readonly string[], readonly atWill: boolean, readonly casting: GrantedSpellSheet['casting'] };

type Resolve = (id: string) => string | null;

const LISTS = ['cantrips', 'known', 'prepared'] as const;

const casts = (r: ResourceSheet, spell: string): boolean => r.spell === spell || r.casts?.includes(spell) === true;

/** The spells given outside the classes, each once: one a class has ready is listed there alone. */
export function givenSpells(sheet: DerivedSheet): readonly Pick<GrantedSpellSheet, 'spell' | 'casting'>[] {
  const ready = new Set(sheet.spellcasting.flatMap((c) => c.ready));
  const cast = sheet.resources.flatMap((r) => [...(r.spell === undefined ? [] : [r.spell]), ...(r.casts ?? [])]);
  const spells = new Set([...sheet.grantedSpells.map((g) => g.spell), ...cast]);
  return [...spells].filter((id) => !ready.has(id)).map((spell) => ({ spell, casting: sheet.grantedSpells.find((g) => g.spell === spell)?.casting ?? null }));
}

/** The counter of `feature` and the spells a use of it casts, when casting one is all that using the feature does. */
export function castWithUse(character: Character, sheet: DerivedSheet, modes: ModesFacts | null, feature: string): { readonly resource: ResourceSheet, readonly spells: readonly string[] } | null {
  const [cost, ...more] = costOf(character, sheet, feature);
  if (modes !== null || cost === undefined || more.length > 0) return null;
  const { resource } = cost;
  return resource.entry === feature && resource.casts !== undefined ? { resource, spells: resource.casts } : null;
}

/** The class that has the spell ready; null when only a feature gives it. */
export const casterOf = (sheet: DerivedSheet, spell: string): string | null => sheet.spellcasting.find((c) => c.ready.includes(spell))?.class ?? null;

function fromClass(character: Character, caster: SpellcastingSheet, spell: string, resolve: Resolve): SpellSource[] {
  if (!caster.alwaysPrepared.includes(spell)) {
    // The spellbook alone makes nothing ready.
    const lists = LISTS.filter((list) => caster[list]?.chosen.includes(spell) === true && !(list === 'known' && caster.preparation === 'spellbook'));
    return lists.map((list) => ({ kind: 'picked', class: caster.class, list, counted: true }));
  }
  const subclass = character.classes.find((c) => resolve(c.class) === caster.class)?.subclass ?? null;
  const held = Object.entries(character.spells).filter(([cls]) => resolve(cls) === caster.class);
  const picked = LISTS.filter((list) => held.some(([, section]) => Object.keys(section[list]).some((id) => resolve(id) === spell)));
  return [
    { kind: 'always', class: caster.class, subclass },
    ...picked.map((list): SpellSource => ({ kind: 'picked', class: caster.class, list, counted: false })),
  ];
}

/** Everything that gives the character `spell`, the classes first. */
export function spellSources(character: Character, sheet: DerivedSheet, spell: string, resolve: Resolve): SpellSource[] {
  return [
    ...sheet.spellcasting.flatMap((caster) => fromClass(character, caster, spell, resolve)),
    ...sheet.resources.filter((r) => casts(r, spell)).map((resource): SpellSource => ({ kind: 'use', resource, left: usesLeft(character, resource) })),
    ...sheet.grantedSpells.filter((g) => g.spell === spell).map(({ from, atWill, casting }): SpellSource => ({ kind: 'granted', from, atWill, casting })),
  ];
}
