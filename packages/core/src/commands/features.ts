// Using a feature: its cost, its effect or its mode, and the mode it replaces, in one fact.
import * as v from 'valibot';
import type { RuleId } from '../log/types.ts';
import type { Author, Handler, HandlerResult } from '../pipeline/types.ts';
import type { ContentId, RulesEngine, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { durationSchema, effectId, lastsSchema, placed, type Placed } from './active.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { leaveUses, usesLeft } from './counters.ts';
import { drop, own, refuse } from './effects.ts';
import { changeOf, costOf, modesOn, type Cost, type ModeChange, type ModeOn } from './modes.ts';
import { counterLimit, playSheet } from './play.ts';

const schema = v.strictObject({
  character: characterId,
  feature: contentId,
  /** The mode to put on; null for a feature that has none. */
  option: v.nullable(contentId),
  effect: v.nullable(v.strictObject({ targets: v.record(characterId, effectId), duration: durationSchema, lasts: lastsSchema })),
  /** False uses it and spends nothing. */
  pay: v.boolean(),
  /** Leaves the modes already on, past what the feature allows. */
  keep: v.boolean(),
  combat: v.nullable(v.pipe(v.string(), v.maxLength(100))),
});

type Use = v.InferOutput<typeof schema>;

const dropOf = (m: ModeOn) => drop(['characters', m.character, 'effects', m.id], m.effect);

/** A feature with no modes put again on a target takes the place of its own effect there. */
const putAgain = (on: readonly ModeOn[], effect: Placed | null): ModeChange => ({
  ended: on.filter((m) => effect !== null && Object.hasOwn(effect.targets, m.character)),
  replaced: null,
  over: false,
  due: true,
});

/** The effects that take `costs`, or the refusal when a counter does not hold enough. */
function take(c: Character, costs: readonly Cost[]): HandlerResult {
  const short = costs.find((cost) => usesLeft(c, cost.resource) < cost.amount);
  if (short) return refuse('noUsesLeft', { left: usesLeft(c, short.resource) });
  return { effects: costs.flatMap(({ resource, amount }) => leaveUses(c, resource, usesLeft(c, resource) - amount)) };
}

export function featureHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  /** The live option of `feature` the command names, null when the feature has no modes, or the refusal's code. */
  const optionOf = (a: Use, feature: ContentId, by: Author): { option: ContentId | null } | string => {
    if (packs.modes(feature) === null) return a.option === null ? { option: null } : 'notAMode';
    if (a.option === null) return 'chooseMode';
    const option = knownTo(packs, players, by)(a.option, 'option');
    if (option === null) return 'unknownContent';
    if (packs.optionOf(option) !== feature) return 'notAMode';
    return a.effect === null ? 'invalidArgs' : { option };
  };

  const useFeature: Handler['resolve'] = (state: CampaignState, args, _dice, by) => {
    const a = parseArgs(schema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    if (!sheet) return refuse('badCharacter');
    const feature = packs.resolve(a.feature);
    if (feature === null || ![...sheet.features, ...sheet.traits, ...sheet.feats].includes(feature)) return refuse('noFeature');
    if (a.combat !== null && state.combat?.id !== a.combat) return refuse('staleCombat');
    const picked = optionOf(a, feature, by);
    if (typeof picked === 'string') return refuse(picked);

    const facts = packs.modes(feature);
    const on = modesOn(state, packs, c.id, feature);
    const change = facts && picked.option !== null ? changeOf(facts, sheet, on, picked.option, a.keep) : putAgain(on, a.effect);
    if (change === null) return refuse('modesFull');
    const costs = change.due ? costOf(c, sheet, feature) : [];
    if (costs.length === 0 && a.effect === null) return refuse('nothingToUse');
    const paid = a.pay ? take(c, costs) : { effects: [] };
    if ('reject' in paid) return paid;

    // A change that costs nothing goes on until the mode it replaces would have ended, or it would never end.
    const going = change.due ? null : change.replaced?.effect;
    const effect: Placed | null = a.effect && going ? { ...a.effect, duration: going.duration, lasts: going.lasts } : a.effect;
    const puts = effect === null ? [] : placed(state, c, by, { kind: 'entry', entry: picked.option ?? feature }, effect, null, going ? going.ends : undefined);
    if (typeof puts === 'string') return refuse(puts);
    const broken: RuleId[] = [...(!a.pay && costs.length > 0 ? ['featureNotPaid'] : []), ...(change.over ? ['modeLimit'] : [])];
    return { effects: [...paid.effects, ...change.ended.map(dropOf), ...puts], broken };
  };

  return { useFeature: { category: 'play', version: 1, resolve: useFeature, limit: counterLimit(engine, packs) } };
}
