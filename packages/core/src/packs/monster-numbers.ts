// A monster entry's armor class and average hit points, in either shape a pack holds them: our format's
// (`armorClass: [{ value }]`, `hitPoints`) and the first format's (`ac`, `hp`).

/** What a fight proposes for a monster of the packs; null where the entry gives none. */
export interface MonsterNumbers {
  readonly ac: number | null
  readonly maxHp: number | null
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** Of several armor classes, the first: the others depend on what the stat block says. */
function armorClassOf(data: Readonly<Record<string, unknown>>): number | null {
  const listed = data['armorClass'];
  if (Array.isArray(listed)) return isRecord(listed[0]) ? count(listed[0]['value']) : null;
  return count(data['ac']);
}

/** The numbers of a monster entry's `data`. */
export function monsterNumbers(data: unknown): MonsterNumbers {
  if (!isRecord(data)) return { ac: null, maxHp: null };
  return { ac: armorClassOf(data), maxHp: count(data['hitPoints'] ?? data['hp']) };
}

/** What a monster adds to its initiative roll: the bonus written, or its Dexterity's; null where the entry gives neither. */
export function monsterInitiative(data: unknown): number | null {
  if (!isRecord(data)) return null;
  const { initiative, abilities } = data;
  if (isRecord(initiative) && Number.isSafeInteger(initiative['bonus'])) return initiative['bonus'] as number;
  const dex = isRecord(abilities) ? count(abilities['dex']) : null;
  return dex === null ? null : Math.floor((dex - 10) / 2);
}
