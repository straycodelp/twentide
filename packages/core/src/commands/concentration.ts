// The Constitution save that keeps concentration after damage.
import * as v from 'valibot';
import type { Roll } from '../log/types.ts';
import type { Handler } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { concentrationDrops, integer, isEffectPath } from './active.ts';
import { characterId, parseArgs } from './args.ts';
import { done, own, refuse, set } from './effects.ts';

const MIN_DC = 10;
const MAX_DC = 30;
const MAX_BONUS = 30;

/** The DC of the save after `damage` from one source. */
export const concentrationDc = (damage: number): number => Math.min(MAX_DC, Math.max(MIN_DC, Math.floor(damage / 2)));

/**
 * `roll`: the number on the d20 that counts; `advantage`: the table rolls two dice and keeps the higher. `bonus`: what
 * the sheet does not add by itself (a die of Bless).
 */
const schema = v.pipe(
  v.strictObject({
    character: characterId,
    dc: integer(1, MAX_DC),
    roll: v.optional(integer(1, 20)),
    advantage: v.optional(v.boolean()),
    bonus: v.optional(integer(-MAX_BONUS, MAX_BONUS)),
  }),
  v.check((a) => a.roll === undefined || a.advantage !== true, 'advantage is for a roll of the table'),
);

export function concentrationHandlers(engine: RulesEngine, packs: RulesPacks): Readonly<Record<string, Handler>> {
  const concentrationSave: Handler['resolve'] = (state, args, dice) => {
    const a = parseArgs(schema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    if (!c.concentration) return refuse('noConcentration');
    const sheet = sheetOf(engine, packs, c);
    if (!sheet) return refuse('badCharacter');

    const results = a.roll === undefined ? Array.from({ length: a.advantage ? 2 : 1 }, () => dice.roll(20)) : [];
    const rolls: Roll[] = results.length === 0 ? [] : [{ expr: a.advantage ? '2d20kh1' : '1d20', results, source: 'table' }];
    const total = (a.roll ?? Math.max(...results)) + sheet.saves.con.bonus + (a.bonus ?? 0);
    const lost = total >= a.dc ? [] : [...concentrationDrops(state, c.concentration.id), set(['characters', c.id, 'concentration'], null, c.concentration)];
    return { ...done(...lost), rolls };
  };

  return {
    concentrationSave: { category: 'play', version: 1, resolve: concentrationSave, consequential: (e) => isEffectPath(e) && e.op === 'drop' },
  };
}
