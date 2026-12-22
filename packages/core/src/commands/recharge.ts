// The charges a rest gives back to the items a character carries, worn or not: they are the item's, not the wearer's.
import type { Effect, Roll } from '../log/types.ts';
import type { HandlerResult } from '../pipeline/types.ts';
import type { Dice } from '../rules/dice.ts';
import type { ChargesFacts, RulesPacks } from '../rules/types.ts';
import type { Character, ItemInstance, ItemInstanceId } from '../state/types.ts';
import { add, own, refuse } from './effects.ts';

/** What was rolled by hand for each item, as its dice say with their bonus. */
export type Regained = Readonly<Record<ItemInstanceId, number>>;

interface DiceExpression {
  readonly count: number
  /** 0 for a plain number. */
  readonly sides: number
  readonly bonus: number
}

/** `1d6+1` or `2`, as the packs write it. */
function parsed(expr: string): DiceExpression {
  const [, first = '0', sides, bonus = '0'] = /^(\d+)(?:d(\d+))?([+-]\d+)?$/.exec(expr) ?? [];
  return sides === undefined ? { count: 0, sides: 0, bonus: Number(first) + Number(bonus) } : { count: Number(first), sides: Number(sides), bonus: Number(bonus) };
}

interface Given {
  readonly charges: number
  readonly roll?: Roll
}

/** What a die can give back, for a number rolled by hand; null when `expr` has no die to roll. */
export function rollRange(expr: string): { readonly min: number, readonly max: number } | null {
  const { count, sides, bonus } = parsed(expr);
  return count === 0 ? null : { min: count + bonus, max: count * sides + bonus };
}

/** What the dice give; null when `told` is a number they cannot. */
function rolled(expr: string, told: number | undefined, dice: Dice): Given | null {
  const { count, sides, bonus } = parsed(expr);
  if (told !== undefined) return told >= count + bonus && told <= count * sides + bonus ? { charges: told } : null;
  if (count === 0) return { charges: bonus };
  const results = Array.from({ length: count }, () => dice.roll(sides));
  return { charges: results.reduce((sum, n) => sum + n, bonus), roll: { expr, results, source: 'table' } };
}

function givenBack(item: ItemInstance, facts: ChargesFacts, kind: 'shortRest' | 'longRest', told: number | undefined, dice: Dice): Given | null {
  if (kind === 'shortRest' && facts.recovery === 'long') return { charges: facts.shortRegain ?? 0 };
  return kind === 'longRest' && facts.regains !== null ? rolled(facts.regains, told, dice) : { charges: item.used };
}

/** The effects and the rolls of a rest on the items that have charges spent. */
export function recharge(packs: RulesPacks, c: Character, kind: 'shortRest' | 'longRest', regained: Regained, dice: Dice): HandlerResult {
  if (Object.keys(regained).some((id) => !own(c.inventory, id))) return refuse('noItem');
  const effects: Effect[] = [];
  const rolls: Roll[] = [];
  for (const id of Object.keys(c.inventory).toSorted()) {
    const item = c.inventory[id] as ItemInstance;
    const facts = item.used > 0 ? packs.charges(item.entry) : null;
    if (facts === null) continue;
    const given = givenBack(item, facts, kind, own(regained, id), dice);
    if (given === null) return refuse('invalidArgs');
    const by = Math.min(item.used, Math.max(0, given.charges));
    if (by > 0) effects.push(add(['characters', c.id, 'inventory', id, 'used'], -by));
    if (given.roll) rolls.push(given.roll);
  }
  return { effects, rolls };
}
