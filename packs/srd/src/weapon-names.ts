// The engine names a proficiency of its own for every kind of weapon. The SRD has an entry, with a name to show, only for
// those a class or an item of it asks for: the others would lead nowhere in a pack, so they are left out.
import type { Draft } from './from-engine.ts';

const nameOf = (data: Draft['data']): string => `${String(data['category'])}:${String(data['target'])}`;

/** `entries` with the weapons naming only the proficiencies that have an entry; a weapon left with none stops the build. */
export function withKnownProficiencies(entries: Readonly<Record<string, Draft>>): Record<string, Draft> {
  const known = new Set(Object.values(entries).flatMap((e) => (e.kind === 'proficiency' ? [nameOf(e.data)] : [])));
  return Object.fromEntries(
    Object.entries(entries).map(([id, e]) => {
      const weapon = e.data?.['weapon'] as { readonly proficiency: readonly string[] } | undefined;
      if (weapon === undefined) return [id, e];
      const proficiency = weapon.proficiency.filter((name) => known.has(name));
      if (proficiency.length === 0) throw new Error(`${id}: no proficiency of the weapon has an entry`);
      return [id, { ...e, data: { ...e.data, weapon: { ...weapon, proficiency } } }];
    }),
  );
}
