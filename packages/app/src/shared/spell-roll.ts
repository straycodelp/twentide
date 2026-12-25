// What is rolled at the table for a spell, read from the numbers its entry gives.
import { record, textual } from './entry-facts.ts';

export interface SpellRoll {
  /** Who rolls: the caster to hit, the targets to save, or nobody before the damage or the healing. */
  readonly kind: 'attack' | 'save' | 'damage' | 'heal'
  /** Of a save. */
  readonly ability: string | null
  /** A success halves the damage. */
  readonly half: boolean
  readonly dice: string | null
  /** The damage type. */
  readonly type: string | null
}

export interface Casting {
  /** The level of the slot that pays; 0 for a cantrip. */
  readonly slot: number
  /** The character's level, which grows a cantrip. */
  readonly level: number
  /** The casting ability's modifier. */
  readonly modifier: number
}

/** The dice of the highest step reached, from a table by level. */
function reached(table: unknown, level: number): string | null {
  const steps = Object.keys(record(table) ?? {}).map(Number).filter((n) => n <= level);
  return steps.length === 0 ? null : textual(record(table)?.[String(Math.max(...steps))]);
}

const withModifier = (dice: string, modifier: number): string =>
  dice.replace(/\s*\+\s*MOD/, modifier === 0 ? '' : modifier > 0 ? ` + ${modifier}` : ` − ${-modifier}`);

export function spellRoll(data: Readonly<Record<string, unknown>>, { slot, level, modifier }: Casting): SpellRoll | null {
  const plain = { ability: null, half: false, type: null };
  const heal = reached(data['healAtSlotLevel'], slot);
  if (heal !== null) return { ...plain, kind: 'heal', dice: withModifier(heal, modifier) };
  const damage = record(Array.isArray(data['damage']) ? data['damage'][0] : null);
  const dice = damage === null ? null : (reached(damage['damageAtSlotLevel'], slot) ?? reached(damage['damageAtCharacterLevel'], level));
  const type = textual(record(damage?.['damageType'])?.['index']);
  const dc = record(data['dc']);
  const ability = textual(record(dc?.['dcType'])?.['index']);
  if (ability !== null) return { kind: 'save', ability, half: dc?.['dcSuccess'] === 'half', dice, type };
  if (textual(data['attackType']) !== null) return { ...plain, kind: 'attack', dice, type };
  return dice === null ? null : { ...plain, kind: 'damage', dice, type };
}
