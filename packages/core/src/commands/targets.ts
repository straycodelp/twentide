// Damage and healing of several creatures at once, characters and monsters of the fight: one event, one fact, one undo.
import * as v from 'valibot';
import type { Effect } from '../log/types.ts';
import type { ConcentrationSave, Handler, HandlerResult } from '../pipeline/types.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character, Combat, Combatant, CreatureRef } from '../state/types.ts';
import { concentrationEnd } from './active.ts';
import { concentrationDue } from './concentration.ts';
import { characterId, parseArgs } from './args.ts';
import { combatantId, combatId, fightOf, isFight } from './combat.ts';
import { add, own, refuse } from './effects.ts';
import { counterEffects, counterLimit, countersOf, playSheet } from './play.ts';

const MAX_AMOUNT = 100_000;
const amount = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_AMOUNT));
const target = v.union([v.strictObject({ character: characterId }), v.strictObject({ combatant: combatantId })]);

/** A list of any length: the size of a command bounds it. */
const schema = v.strictObject({
  combat: v.optional(combatId),
  targets: v.pipe(v.array(v.strictObject({ target, amount })), v.minLength(1)),
});
type Target = v.InferOutput<typeof schema>['targets'][number];

type Monster = Extract<Combatant, { kind: 'monster' }>;

type Way = 'damage' | 'heal';

/** What one target adds to the fact. */
interface Part {
  readonly effects: readonly Effect[]
  readonly follows?: readonly Effect[]
  readonly saves?: readonly ConcentrationSave[]
}

const keyOf = (t: CreatureRef): string => ('character' in t ? `character:${t.character}` : `combatant:${t.combatant}`);

/** What a monster's damage moves by: it stays between 0 and its maximum, uncapped while that is not known. */
function monsterBy(m: Monster, way: Way, n: number): number {
  if (way === 'heal') return -Math.min(n, m.damage);
  return m.maxHp === null ? n : Math.max(0, Math.min(n, m.maxHp - m.damage));
}

/** The path of a monster's damage, and its maximum. */
const monsterDamage = (state: CampaignState, path: readonly string[]): number | null | undefined => {
  if (path[0] !== 'combat' || path[1] !== 'combatants' || path[3] !== 'damage' || path.length !== 4 || state.combat === null) return undefined;
  const m = own(state.combat.combatants, path[2] ?? '');
  return m?.kind === 'monster' ? m.maxHp : null;
};

export function targetHandlers(engine: RulesEngine, packs: RulesPacks): Readonly<Record<string, Handler>> {
  const rules = engine.play;
  const characterLimit = counterLimit(engine, packs);
  const limit: NonNullable<Handler['limit']> = (state, path) => {
    const max = monsterDamage(state, path);
    return max === undefined ? characterLimit(state, path) : max;
  };

  /** A character's part: as `applyDamage` and `heal` do it. At 0 hit points concentration ends with no save. */
  function characterPart(state: CampaignState, c: Character, way: Way, n: number): Part | HandlerResult {
    if (way === 'heal' && c.deathSaves.failures >= 3) return refuse('dead', { character: c.id });
    const sheet = playSheet(engine, packs, c);
    if (!sheet) return refuse('badCharacter', { character: c.id });
    const before = countersOf(c);
    const after = way === 'damage' ? rules.damage(before, sheet, n, false) : rules.heal(before, sheet, n);
    const down = way === 'damage' && n > 0 && after.damage >= sheet.hitPoints.max;
    const effects = counterEffects(c, before, after);
    if (way === 'heal') return { effects };
    return down ? { effects, follows: concentrationEnd(state, c) } : { effects, saves: concentrationDue(state, [{ target: { character: c.id }, amount: n }]) };
  }

  function part(state: CampaignState, fight: Combat | null, t: Target, way: Way): Part | HandlerResult {
    if ('character' in t.target) {
      const c = own(state.characters, t.target.character);
      return c ? characterPart(state, c, way, t.amount) : refuse('noCharacter', { character: t.target.character });
    }
    const m = fight === null ? undefined : own(fight.combatants, t.target.combatant);
    if (m?.kind !== 'monster') return refuse('noCombatant', { combatant: t.target.combatant });
    const by = monsterBy(m, way, t.amount);
    return { effects: by === 0 ? [] : [add(['combat', 'combatants', t.target.combatant, 'damage'], by)] };
  }

  /** A target that would be refused refuses the whole command, named in the reason. */
  const resolve = (way: Way): Handler['resolve'] => (state, args) => {
    const a = parseArgs(schema, args);
    const keys = a.targets.map((t) => keyOf(t.target));
    if (new Set(keys).size !== keys.length) return refuse('invalidArgs');
    if (a.combat === undefined && a.targets.some((t) => 'combatant' in t.target)) return refuse('invalidArgs');
    const fight = a.combat === undefined ? null : fightOf(state, a.combat);
    if (fight !== null && !isFight(fight)) return fight;
    const effects: Effect[] = [];
    const follows: Effect[] = [];
    const saves: ConcentrationSave[] = [];
    for (const t of a.targets) {
      const result = part(state, fight, t, way);
      if ('reject' in result) return result;
      effects.push(...result.effects);
      follows.push(...(result.follows ?? []));
      saves.push(...(result.saves ?? []));
    }
    return { effects, follows, saves };
  };

  const play = (way: Way): Handler => ({ category: 'play', version: 1, resolve: resolve(way), limit });
  return { damageTargets: play('damage'), healTargets: play('heal') };
}
