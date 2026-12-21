// The spellbook: learning, preparing and casting spells. The engine checks limits and lists.
import * as v from 'valibot';
import type { Effect, Path, RuleId } from '../log/types.ts';
import type { Author, Handler, HandlerResult } from '../pipeline/types.ts';
import { givenOf } from '../rules/check.ts';
import type { DerivedSheet, ResourceSheet, RulesEngine, RulesPacks, SpellcastingSheet, SpellFacts } from '../rules/types.ts';
import { counterAmong, keysFor } from '../rules/stored-ids.ts';
import type { ActiveEffect, CampaignState, Character, SpellSection } from '../state/types.ts';
import { concentrationDrops, concentrationId, durationSchema, effectId, integer, lastsSchema, placed } from './active.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { usesLeft } from './counters.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';
import { coinAmount, coinEffects, COINS } from './inventory.ts';
import { costOf, holdsEntry, takeCosts, type Cost } from './modes.ts';
import { counterLimit, playSheet } from './play.ts';

const MAX_PREPARED_CHANGES = 50;
const MAX_WITH = 10;

type List = 'cantrips' | 'known' | 'prepared';

const listSchema = v.picklist(['cantrips', 'known']);
const learnSchema = v.strictObject({ character: characterId, class: contentId, spell: contentId, list: listSchema });
const spellList = v.pipe(v.array(contentId), v.maxLength(MAX_PREPARED_CHANGES));
const prepareSchema = v.strictObject({ character: characterId, class: contentId, add: spellList, remove: spellList });

const pay = v.nullable(
  v.union([
    v.strictObject({ slot: integer(1, 9) }),
    v.strictObject({ pact: v.literal(true) }),
    v.strictObject({ use: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) }),
    v.strictObject({ ritual: v.literal(true) }),
  ]),
);

const castSchema = v.strictObject({
  character: characterId,
  spell: contentId,
  class: v.nullable(contentId),
  pay,
  concentration: v.nullable(concentrationId),
  effect: v.nullable(v.strictObject({ targets: v.record(characterId, effectId), duration: durationSchema, lasts: lastsSchema })),
  coins: v.nullable(v.strictObject({ cp: coinAmount, sp: coinAmount, ep: coinAmount, gp: coinAmount, pp: coinAmount })),
  combat: v.nullable(v.pipe(v.string(), v.maxLength(100))),
  /** Features used in this casting (Metamagic); `pay: false` uses one and spends nothing. */
  with: v.optional(v.pipe(v.array(v.strictObject({ feature: contentId, pay: v.boolean() })), v.maxLength(MAX_WITH)), []),
});

type Cast = v.InferOutput<typeof castSchema>;

const EMPTY_SECTION: SpellSection = { cantrips: {}, known: {}, prepared: {} };

const spellPath = (c: Character, cls: string, list: List, spell: string): Path => ['characters', c.id, 'spells', cls, list, spell];

/** Where the spell is in a list of the class, under whichever ids both are saved. */
function heldAt(packs: RulesPacks, c: Character, cls: string, list: List, spell: string): { readonly path: Path, readonly value: unknown }[] {
  const resolve = (id: string): string | null => packs.resolve(id);
  return keysFor(c.spells, cls, resolve).flatMap((section) => {
    const held = c.spells[section]?.[list] ?? {};
    return keysFor(held, spell, resolve).map((key) => ({ path: spellPath(c, section, list, key), value: held[key] }));
  });
}

/** Puts spells in a list, with the class's section first when it has none. */
function putSpells(packs: RulesPacks, c: Character, cls: string, list: List, spells: readonly string[]): Effect[] {
  const fresh = [...new Set(spells)].filter((id) => heldAt(packs, c, cls, list, id).length === 0);
  if (fresh.length === 0) return [];
  const [section] = keysFor(c.spells, cls, (id) => packs.resolve(id));
  return [...(section === undefined ? [put(['characters', c.id, 'spells', cls], EMPTY_SECTION, undefined)] : []), ...fresh.map((id) => put(spellPath(c, section ?? cls, list, id), {}, undefined))];
}

const dropSpell = (packs: RulesPacks, c: Character, cls: string, list: List, spell: string): Effect[] =>
  heldAt(packs, c, cls, list, spell).map(({ path, value }) => drop(path, value));

/** Whether `list` is one the class keeps spells in. */
function usesList(caster: SpellcastingSheet, list: List): boolean {
  if (list === 'cantrips') return caster.cantrips !== null;
  return list === 'known' ? caster.preparation !== 'prepared' : caster.preparation !== 'known';
}

interface Payment {
  readonly effects: readonly Effect[]
  /** The use of a counter, taken together with what the features used with the spell cost. */
  readonly costs: readonly Cost[]
  readonly level: number
}

const castBy = (r: ResourceSheet, spell: string): boolean => r.spell === spell || r.casts?.includes(spell) === true;

/** What paying for the spell spends, and the level it is cast at; a reason when it cannot be paid. */
function payFor(packs: RulesPacks, c: Character, sheet: DerivedSheet, spell: string, facts: SpellFacts, paid: Cast['pay']): Payment | string {
  if (paid === null) return facts.level === 0 || sheet.grantedSpells.some((g) => g.spell === spell && g.atWill) ? { effects: [], costs: [], level: facts.level } : 'invalidArgs';
  if (facts.level === 0) return 'invalidArgs';
  if ('ritual' in paid) return facts.ritual ? { effects: [], costs: [], level: facts.level } : 'notRitual';
  if ('slot' in paid) {
    const used = own(c.slots.used, String(paid.slot)) ?? 0;
    if (paid.slot < facts.level || used >= (sheet.spellSlots[paid.slot - 1] ?? 0)) return 'noSlot';
    return { effects: [add(['characters', c.id, 'slots', 'used', String(paid.slot)], 1)], costs: [], level: paid.slot };
  }
  if ('pact' in paid) {
    const pact = sheet.pactSlots;
    if (!pact || pact.level < facts.level || c.slots.pactUsed >= pact.count) return 'noSlot';
    return { effects: [add(['characters', c.id, 'slots', 'pactUsed'], 1)], costs: [], level: pact.level };
  }
  const resource = sheet.resources.find((r) => r.id === counterAmong(packs.counter(paid.use), sheet.resources) && castBy(r, spell));
  if (!resource || usesLeft(c, resource) < 1) return 'noUse';
  return { effects: [], costs: [{ resource, amount: 1 }], level: facts.level };
}

interface Beside {
  readonly costs: readonly Cost[]
  readonly broken: readonly RuleId[]
}

/** What the features used with the spell cost, or why one cannot be. */
function besideOf(c: Character, sheet: DerivedSheet, packs: RulesPacks, used: Cast['with']): Beside | string {
  const features = used.map((u) => packs.resolve(u.feature));
  if (new Set(features).size !== features.length) return 'invalidArgs';
  const each = used.map(({ pay: paid }, i): Beside | string => {
    const feature = features[i] ?? null;
    if (feature === null || !holdsEntry(sheet, feature)) return 'noFeature';
    if (!packs.withSpell(feature)) return 'notWithSpell';
    const costs = costOf(c, sheet, feature);
    return paid ? { costs, broken: [] } : { costs: [], broken: costs.length > 0 ? ['featureNotPaid'] : [] };
  });
  const refused = each.find((b) => typeof b === 'string');
  if (refused !== undefined) return refused;
  const beside = each.filter((b) => typeof b !== 'string');
  return { costs: beside.flatMap((b) => b.costs), broken: [...new Set(beside.flatMap((b) => b.broken))] };
}

/** Whether the spell is ready: on the class's ready list, or, when no class is named, given by the sheet or cast by a use of it. */
function isReady(sheet: DerivedSheet, caster: SpellcastingSheet | null, spell: string, paid: Cast['pay']): boolean {
  if (caster === null) return sheet.grantedSpells.some((g) => g.spell === spell) || sheet.resources.some((r) => castBy(r, spell));
  // A spellbook's rituals are cast from the book, prepared or not.
  const fromBook = paid !== null && 'ritual' in paid && caster.preparation === 'spellbook' && caster.known?.chosen.includes(spell) === true;
  return fromBook || caster.ready.includes(spell);
}

const spells = (resolve: Handler['resolve']): Handler => ({ category: 'spells', version: 1, resolve });

export function spellHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  /** The character, its sheet and the casting of `cls`, or the refusal. */
  const withCaster = (state: CampaignState, id: string, cls: string, run: (c: Character, caster: SpellcastingSheet) => HandlerResult): HandlerResult => {
    const c = own(state.characters, id);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    if (!sheet) return refuse('badCharacter');
    const live = packs.resolve(cls);
    const caster = sheet.spellcasting.find((s) => s.class === live);
    return caster ? run(c, caster) : refuse('notACaster');
  };

  const spellOf = (by: Author, id: string): { id: string, facts: SpellFacts } | null => {
    const live = knownTo(packs, players, by)(id, 'spell');
    const facts = live === null ? null : packs.spell(live);
    return live === null || facts === null ? null : { id: live, facts };
  };

  const learnSpell: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(learnSchema, args);
    return withCaster(state, a.character, a.class, (c, caster) => {
      const spell = spellOf(by, a.spell);
      if (!spell) return refuse('unknownContent');
      if (!usesList(caster, a.list) || (spell.facts.level === 0) !== (a.list === 'cantrips')) return refuse('wrongList');
      return done(...putSpells(packs, c, caster.class, a.list, [spell.id]));
    });
  };

  const forgetSpell: Handler['resolve'] = (state, args) => {
    const a = parseArgs(learnSchema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const cls = packs.resolve(a.class) ?? a.class;
    const spell = packs.resolve(a.spell) ?? a.spell;
    // A spell out of the book can no longer be prepared from it.
    const prepared = a.list === 'known' ? dropSpell(packs, c, cls, 'prepared', spell) : [];
    return done(...dropSpell(packs, c, cls, a.list, spell), ...prepared);
  };

  const prepareSpells: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(prepareSchema, args);
    if (a.add.some((id) => a.remove.includes(id))) return refuse('invalidArgs');
    return withCaster(state, a.character, a.class, (c, caster) => {
      if (!usesList(caster, 'prepared')) return refuse('wrongList');
      const added = a.add.map((id) => spellOf(by, id));
      if (added.some((s) => s === null || s.facts.level === 0)) return refuse('unknownContent');
      const puts = putSpells(packs, c, caster.class, 'prepared', added.flatMap((s) => (s ? [s.id] : [])));
      const drops = [...new Set(a.remove.map((id) => packs.resolve(id) ?? id))].flatMap((id) => dropSpell(packs, c, caster.class, 'prepared', id));
      return done(...puts, ...drops);
    });
  };

  const castSpell: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(castSchema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    if (!sheet) return refuse('badCharacter');
    const spell = spellOf(by, a.spell);
    if (!spell) return refuse('unknownContent');
    const caster = a.class === null ? null : (sheet.spellcasting.find((s) => s.class === packs.resolve(a.class ?? '')) ?? undefined);
    if (caster === undefined) return refuse('notACaster');
    if (a.combat !== null && state.combat?.id !== a.combat) return refuse('staleCombat');

    const payment = payFor(packs, c, sheet, spell.id, spell.facts, a.pay);
    if (typeof payment === 'string') return refuse(payment);
    const beside = besideOf(c, sheet, packs, a.with);
    if (typeof beside === 'string') return refuse(beside);
    const taken = takeCosts(c, [...payment.costs, ...beside.costs]);
    if ('reject' in taken) return taken;
    if (spell.facts.concentration !== (a.concentration !== null)) return refuse(spell.facts.concentration ? 'invalidArgs' : 'notConcentration');
    if (a.concentration !== null && c.concentration?.id === a.concentration) return refuse('exists');
    if (a.coins && COINS.some((coin) => (a.coins?.[coin] ?? 0) > c.coins[coin])) return refuse('notEnoughCoins');

    const source: ActiveEffect['source'] = { kind: 'entry', entry: spell.id, ...(payment.level > 0 && { level: payment.level }) };
    const targets = a.effect === null ? [] : placed(state, c, by, source, a.effect, a.concentration, givenOf(engine, packs, spell.id, c));
    if (typeof targets === 'string') return refuse(targets);

    const concentration =
      a.concentration === null
        ? []
        : [...(c.concentration ? concentrationDrops(state, c.concentration.id) : []), set(['characters', c.id, 'concentration'], { spell: spell.id, id: a.concentration }, c.concentration)];
    const broken: RuleId[] = [...(isReady(sheet, caster, spell.id, a.pay) ? [] : ['spellNotReady']), ...beside.broken];
    return { effects: [...payment.effects, ...taken.effects, ...concentration, ...targets, ...(a.coins ? coinEffects(c, a.coins, -1) : [])], broken };
  };

  return {
    learnSpell: spells(learnSpell),
    forgetSpell: spells(forgetSpell),
    prepareSpells: spells(prepareSpells),
    castSpell: { category: 'play', version: 1, resolve: castSpell, limit: counterLimit(engine, packs) },
  };
}
