// The modes a feature has on: which ones, what another would cost, and the counters that live with them.
import { applyEffects } from '../log/effects.ts';
import type { Effect, RuleId } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import type { ContentId, DerivedSheet, ModesFacts, ResourceSheet, RulesPacks } from '../rules/types.ts';
import type { ActiveEffect, CampaignState, Character, CharacterId, EffectId } from '../state/types.ts';
import { isEffectPath } from './active.ts';
import { leaveUses, savedUnder, usesLeft } from './counters.ts';
import { add, own, refuse } from './effects.ts';

/** One effect of a feature in play: the feature's own (`option` is the feature) or one of its modes. */
export interface ModeOn {
  readonly character: CharacterId
  readonly id: EffectId
  readonly option: ContentId
  readonly effect: ActiveEffect
}

/** What `cause` has on of `feature`, on every character. */
export function modesOn(state: { readonly characters: Readonly<Record<CharacterId, Pick<Character, 'id' | 'effects'>>> }, packs: RulesPacks, cause: CharacterId, feature: ContentId): ModeOn[] {
  return Object.values(state.characters).flatMap((c) =>
    Object.entries(c.effects).flatMap(([id, effect]) => {
      if (effect.source.kind !== 'entry' || effect.cause === null || !('character' in effect.cause) || effect.cause.character !== cause) return [];
      const option = packs.resolve(effect.source.entry);
      if (option === null || (option !== feature && packs.optionOf(option) !== feature)) return [];
      return [{ character: c.id, id, option, effect }];
    }),
  );
}

export interface ModeChange {
  /** The modes that end: the same one put on again, and those it replaces. */
  readonly ended: readonly ModeOn[]
  /** The mode another takes the place of, when there is one. */
  readonly replaced: ModeOn | null
  /** More modes are on than the feature allows. */
  readonly over: boolean
  /** Whether the feature's cost is due. */
  readonly due: boolean
}

export const holdsEntry = (sheet: DerivedSheet, id: ContentId): boolean => [...sheet.features, ...sheet.traits, ...sheet.feats].includes(id);

/**
 * What putting `option` on changes, or null when several modes are on, none is free, and which one ends is not said.
 * `keep` leaves the others on, past what the feature allows.
 */
export function changeOf(facts: ModesFacts, sheet: DerivedSheet, on: readonly ModeOn[], option: ContentId, keep: boolean): ModeChange | null {
  const again = on.filter((m) => m.option === option);
  const others = on.filter((m) => m.option !== option);
  const full = new Set(others.map((m) => m.effect.group)).size >= facts.max;
  if (full && !keep && facts.max > 1) return null;
  const replacing = full && !keep;
  const replaced = replacing ? (others[0] ?? null) : null;
  const free = replacing && (facts.pays === 'start' || (facts.freeChangeWith !== null && holdsEntry(sheet, facts.freeChangeWith)));
  return { ended: replacing ? on : again, replaced, over: full && keep, due: !free && (facts.pays !== 'change' || replacing) };
}

export interface Cost {
  readonly resource: ResourceSheet
  readonly amount: number
}

/**
 * What one use of `feature` takes: the points it spends, its own uses, or both (`spends.own`), else the counter of its
 * class that counts it. A pool with no price and a counter filled in play are moved by hand, so they are no cost.
 */
export function costOf(c: Character, sheet: DerivedSheet, feature: ContentId): Cost[] {
  const counter =
    sheet.resources.find((r) => r.entry === feature && r.spell === undefined) ?? sheet.resources.find((r) => r.counts?.includes(feature) && r.spell === undefined);
  const mine: Cost[] = counter && !counter.pool && counter.fills !== 'play' ? [{ resource: counter, amount: 1 }] : [];
  const spend = own(sheet.spends, feature);
  if (!spend) return mine;
  const from = sheet.resources.find((r) => r.id === spend.resource);
  const price: Cost[] = from ? [{ resource: from, amount: spend.cost }] : [];
  if (spend.own === 'first' && mine.some((m) => usesLeft(c, m.resource) > 0)) return mine;
  return spend.own === 'too' ? [...price, ...mine] : price;
}

/** The effects that take `costs`, those on one counter together, or the refusal when a counter does not hold enough. */
export function takeCosts(c: Character, costs: readonly Cost[]): HandlerResult {
  const totals = new Map<string, Cost>();
  for (const { resource, amount } of costs) totals.set(resource.id, { resource, amount: amount + (totals.get(resource.id)?.amount ?? 0) });
  const due = [...totals.values()];
  const short = due.find((cost) => usesLeft(c, cost.resource) < cost.amount);
  if (short) return refuse('noUsesLeft', { left: usesLeft(c, short.resource) });
  return { effects: due.flatMap(({ resource, amount }) => leaveUses(c, resource, usesLeft(c, resource) - amount)) };
}

/** The rules a mode put on by hand breaks, with `addEffect`: one more than allowed, and a cost nobody took. */
export function optionRules(state: CampaignState, packs: RulesPacks, cause: Character, sheet: DerivedSheet, option: ContentId): RuleId[] {
  const feature = packs.optionOf(option);
  const facts = feature === null ? null : packs.modes(feature);
  if (feature === null || facts === null) return [];
  const change = changeOf(facts, sheet, modesOn(state, packs, cause.id, feature), option, true);
  return [...(change?.over ? ['modeLimit'] : []), ...(change?.due && costOf(cause, sheet, feature).length > 0 ? ['featureNotPaid'] : [])];
}

/** The characters and features whose modes `effects` end, at least one. */
function endedBy(packs: RulesPacks, effects: readonly Effect[]): Map<CharacterId, Set<ContentId>> {
  const out = new Map<CharacterId, Set<ContentId>>();
  for (const e of effects) {
    if (e.op !== 'drop' || !isEffectPath(e)) continue;
    const { source, cause } = e.prev as unknown as ActiveEffect;
    if (source.kind !== 'entry' || cause === null || !('character' in cause)) continue;
    const feature = packs.optionOf(source.entry) ?? packs.resolve(source.entry);
    if (feature !== null && packs.modes(feature)) out.set(cause.character, new Set([...(out.get(cause.character) ?? []), feature]));
  }
  return out;
}

export type SheetFor = (state: CampaignState, character: CharacterId) => DerivedSheet | null;

/** What empties the counters that live with the modes `effects` end, when none of the feature is left on. */
function emptiedBy(state: CampaignState, packs: RulesPacks, effects: readonly Effect[], sheetFor: SheetFor): Effect[] {
  const ended = endedBy(packs, effects);
  if (ended.size === 0) return [];
  const next = applyEffects(state as unknown as Record<string, unknown>, effects) as unknown as CampaignState;
  return [...ended].flatMap(([id, features]) =>
    Object.entries(own(next.characters, id)?.resources ?? {})
      .toSorted(([x], [y]) => (x < y ? -1 : 1))
      .flatMap(([resource, { held }]) => {
        if (!held) return [];
        // A counter may be saved under an older name, which only the character's own sheet tells apart.
        const sheet = packs.livesWith(resource) === null ? sheetFor(state, id) : null;
        const feature = packs.livesWith((sheet && savedUnder(sheet, resource)?.id) ?? resource);
        if (feature === null || !features.has(feature) || modesOn(next, packs, id, feature).length > 0) return [];
        return [add(['characters', id, 'resources', resource, 'held'], -held)];
      }),
  );
}

/**
 * The handler, with the counters that live with a feature's modes emptied when its effects end the last of them,
 * whatever ends it: a hand, a turn, a rest, the fight. An undo gives the points back, up to the counter's maximum.
 */
export function emptiesWithModes(handler: Handler, packs: RulesPacks, counter: NonNullable<Handler['limit']>, sheetFor: SheetFor): Handler {
  return {
    ...handler,
    resolve: (state, args, dice, by, granted) => {
      const result = handler.resolve(state, args, dice, by, granted);
      if ('reject' in result) return result;
      const before = result.follows ?? [];
      const emptied = emptiedBy(state, packs, [...result.effects, ...before], sheetFor);
      return emptied.length > 0 ? { ...result, follows: [...before, ...emptied] } : result;
    },
    limit: handler.limit ?? ((state, path) => (path[2] === 'resources' ? counter(state, path) : null)),
  };
}
