// The spellbook: learning, preparing and casting spells. The engine checks limits and lists.
import * as v from 'valibot';
import type { Effect, Path, RuleId } from '../log/types.ts';
import type { Author, Handler, HandlerResult } from '../pipeline/types.ts';
import type { DerivedSheet, RulesEngine, RulesPacks, SpellcastingSheet, SpellFacts } from '../rules/types.ts';
import type { ActiveEffect, CampaignState, Character, SpellSection } from '../state/types.ts';
import { anchor, concentrationDrops, concentrationId, durationSchema, effectId, integer, lastsSchema, MAX_TARGETS } from './active.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { add, done, drop, own, put, refuse, set } from './effects.ts';
import { coinAmount, coinEffects, COINS } from './inventory.ts';
import { counterLimit, playSheet } from './play.ts';

const MAX_PREPARED_CHANGES = 50;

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
});

type Cast = v.InferOutput<typeof castSchema>;

const EMPTY_SECTION: SpellSection = { cantrips: {}, known: {}, prepared: {} };

const spellPath = (c: Character, cls: string, list: List, spell: string): Path => ['characters', c.id, 'spells', cls, list, spell];

/** Puts spells in a list, with the class's section first when it has none. */
function putSpells(c: Character, cls: string, list: List, spells: readonly string[]): Effect[] {
  const section = own(c.spells, cls);
  const fresh = [...new Set(spells)].filter((id) => !own(section?.[list] ?? {}, id));
  if (fresh.length === 0) return [];
  return [...(section ? [] : [put(['characters', c.id, 'spells', cls], EMPTY_SECTION, undefined)]), ...fresh.map((id) => put(spellPath(c, cls, list, id), {}, undefined))];
}

function dropSpell(c: Character, cls: string, list: List, spell: string): Effect[] {
  const held = own(own(c.spells, cls)?.[list] ?? {}, spell);
  return held ? [drop(spellPath(c, cls, list, spell), held)] : [];
}

/** Whether `list` is one the class keeps spells in. */
function usesList(caster: SpellcastingSheet, list: List): boolean {
  if (list === 'cantrips') return caster.cantrips !== null;
  return list === 'known' ? caster.preparation !== 'prepared' : caster.preparation !== 'known';
}

interface Payment {
  readonly effects: readonly Effect[]
  readonly level: number
}

/** What paying for the spell spends, and the level it is cast at; a reason when it cannot be paid. */
function payFor(c: Character, sheet: DerivedSheet, spell: string, facts: SpellFacts, paid: Cast['pay']): Payment | string {
  if (paid === null) return facts.level === 0 ? { effects: [], level: 0 } : 'invalidArgs';
  if (facts.level === 0) return 'invalidArgs';
  if ('ritual' in paid) return facts.ritual ? { effects: [], level: facts.level } : 'notRitual';
  if ('slot' in paid) {
    const used = own(c.slots.used, String(paid.slot)) ?? 0;
    if (paid.slot < facts.level || used >= (sheet.spellSlots[paid.slot - 1] ?? 0)) return 'noSlot';
    return { effects: [add(['characters', c.id, 'slots', 'used', String(paid.slot)], 1)], level: paid.slot };
  }
  if ('pact' in paid) {
    const pact = sheet.pactSlots;
    if (!pact || pact.level < facts.level || c.slots.pactUsed >= pact.count) return 'noSlot';
    return { effects: [add(['characters', c.id, 'slots', 'pactUsed'], 1)], level: pact.level };
  }
  const resource = sheet.resources.find((r) => r.id === paid.use && r.spell === spell);
  const record = own(c.resources, paid.use);
  if (!resource || (record?.used ?? 0) >= resource.max) return 'noUse';
  const path = ['characters', c.id, 'resources', paid.use];
  return { effects: [record ? add([...path, 'used'], 1) : put(path, { used: 1 }, undefined)], level: facts.level };
}

/** Whether the spell is ready: on the class's ready list, or, when no class is named, given by the sheet or cast by a use of it. */
function isReady(sheet: DerivedSheet, caster: SpellcastingSheet | null, spell: string, paid: Cast['pay']): boolean {
  if (caster === null) return sheet.resources.some((r) => r.spell === spell);
  // A spellbook's rituals are cast from the book, prepared or not.
  const fromBook = paid !== null && 'ritual' in paid && caster.preparation === 'spellbook' && caster.known?.chosen.includes(spell) === true;
  return fromBook || caster.ready.includes(spell);
}

/** The effect put on each target, or a reason. */
function effectsOf(state: CampaignState, c: Character, a: Cast, by: Author, source: ActiveEffect['source']): Effect[] | string {
  if (a.effect === null) return [];
  const targets = Object.entries(a.effect.targets).toSorted(([x], [y]) => (x < y ? -1 : 1));
  if (targets.length === 0 || targets.length > MAX_TARGETS || new Set(targets.map(([, id]) => id)).size !== targets.length) return 'invalidArgs';
  const cause = { character: c.id };
  const ends = state.combat?.turn && a.effect.duration ? anchor(state.combat, cause, a.effect.duration) : null;
  const value: ActiveEffect = {
    source,
    cause,
    addedBy: by.person,
    group: targets[0]?.[1] ?? '',
    concentration: a.concentration,
    duration: a.effect.duration,
    ends,
    lasts: a.effect.lasts,
  };
  const effects: Effect[] = [];
  for (const [character, id] of targets) {
    const target = own(state.characters, character);
    if (!target) return 'noCharacter';
    if (own(target.effects, id)) return 'exists';
    effects.push(put(['characters', character, 'effects', id], value, undefined));
  }
  return effects;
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
      return done(...putSpells(c, caster.class, a.list, [spell.id]));
    });
  };

  const forgetSpell: Handler['resolve'] = (state, args) => {
    const a = parseArgs(learnSchema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const cls = packs.resolve(a.class) ?? a.class;
    const spell = packs.resolve(a.spell) ?? a.spell;
    // A spell out of the book can no longer be prepared from it.
    const prepared = a.list === 'known' ? dropSpell(c, cls, 'prepared', spell) : [];
    return done(...dropSpell(c, cls, a.list, spell), ...prepared);
  };

  const prepareSpells: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(prepareSchema, args);
    if (a.add.some((id) => a.remove.includes(id))) return refuse('invalidArgs');
    return withCaster(state, a.character, a.class, (c, caster) => {
      if (!usesList(caster, 'prepared')) return refuse('wrongList');
      const added = a.add.map((id) => spellOf(by, id));
      if (added.some((s) => s === null || s.facts.level === 0)) return refuse('unknownContent');
      const puts = putSpells(c, caster.class, 'prepared', added.flatMap((s) => (s ? [s.id] : [])));
      const drops = [...new Set(a.remove.map((id) => packs.resolve(id) ?? id))].flatMap((id) => dropSpell(c, caster.class, 'prepared', id));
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

    const payment = payFor(c, sheet, spell.id, spell.facts, a.pay);
    if (typeof payment === 'string') return refuse(payment);
    if (spell.facts.concentration !== (a.concentration !== null)) return refuse(spell.facts.concentration ? 'invalidArgs' : 'notConcentration');
    if (a.concentration !== null && c.concentration?.id === a.concentration) return refuse('exists');
    if (a.coins && COINS.some((coin) => (a.coins?.[coin] ?? 0) > c.coins[coin])) return refuse('notEnoughCoins');

    const source: ActiveEffect['source'] = { kind: 'entry', entry: spell.id, ...(payment.level > 0 && { level: payment.level }) };
    const targets = effectsOf(state, c, a, by, source);
    if (typeof targets === 'string') return refuse(targets);

    const concentration =
      a.concentration === null
        ? []
        : [...(c.concentration ? concentrationDrops(state, c.concentration.id) : []), set(['characters', c.id, 'concentration'], { spell: spell.id, id: a.concentration }, c.concentration)];
    const broken: RuleId[] = isReady(sheet, caster, spell.id, a.pay) ? [] : ['spellNotReady'];
    return { effects: [...payment.effects, ...concentration, ...targets, ...(a.coins ? coinEffects(c, a.coins, -1) : [])], broken };
  };

  return {
    learnSpell: spells(learnSpell),
    forgetSpell: spells(forgetSpell),
    prepareSpells: spells(prepareSpells),
    castSpell: { category: 'play', version: 1, resolve: castSpell, limit: counterLimit(engine, packs) },
  };
}
