// Rules check: derives each changed character before and after; warnings added by the command are broken rules.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { applyEffects } from '../log/effects.ts';
import type { Effect, Reason, RuleId } from '../log/types.ts';
import type { RulesCheck } from '../pipeline/types.ts';
import type { ActiveEffect, CampaignState, Character, CharacterId } from '../state/types.ts';
import { levelOf, levelsDue } from './experience.ts';
import { counterAmong, keysFor } from './stored-ids.ts';
import { RulesError, type DerivedSheet, type Given, type ResourceSheet, type RulesActive, type RulesCharacter, type RulesEngine, type ContentId, type RollDie, type RulesPacks, type RulesWarning } from './types.ts';

/** The engine's warning codes that carry another name in our rules; the others keep theirs. */
const RULE_IDS: Readonly<Record<string, RuleId>> = {
  featPrerequisiteEither: 'featPrerequisite',
  grantedPrerequisite: 'featPrerequisite',
  invalidSpell: 'spellNotOnList',
  tooManySpells: 'spellLimit',
  attunementTooMany: 'attunementLimit',
};
/**
 * Limits no exception can lift, because the state would make no sense: a level past 20, an id no pack has, and a pick
 * the engine cannot count (an option the choice does not offer, more than it takes, an improvement raising one
 * ability twice), which would sit in the state doing nothing.
 */
const HARD: ReadonlySet<string> = new Set(['levelTooHigh', 'unknownEntry', 'invalidChoice', 'tooManyChoices', 'asiInvalid']);
/**
 * Picks that no longer count. A character comes to have them when a level goes or a pack changes, so one that arrives
 * from a file may: they are said, and set right by hand, rather than keep it out.
 */
const CARRIED: ReadonlySet<string> = new Set(['invalidChoice', 'tooManyChoices', 'asiInvalid']);
/** Warnings that inform and break no rule: a forced value whose computation changed. */
const INFORMATIVE: ReadonlySet<string> = new Set(['overrideStale']);

/** What is in effect, as the engine counts it; dice are rolled, not counted. */
function activeOf(c: Character): RulesActive[] {
  return Object.keys(c.effects)
    .toSorted()
    .flatMap((id): RulesActive[] => {
      const { source, given } = c.effects[id] as ActiveEffect;
      if (source.kind === 'die') return [];
      if (source.kind === 'custom') {
        const changes = source.changes.flatMap((ch) => (ch.kind === 'die' ? [] : [ch]));
        return changes.length > 0 ? [{ kind: 'custom', id, changes }] : [];
      }
      const instance = source.instance === undefined || !Object.hasOwn(c.inventory, source.instance) ? undefined : c.inventory[source.instance];
      return [{ kind: 'entry', entry: source.entry, level: source.level ?? null, item: instance?.entry ?? null, ...(given !== undefined && { given }) }];
    });
}

export function toRules(c: Character): RulesCharacter {
  const inventory = Object.values(c.inventory).map((i) => ({ item: i.entry, quantity: i.quantity, equipped: i.equipped, attuned: i.attuned }));
  return {
    id: c.id,
    species: c.species,
    background: c.background,
    abilities: c.abilities,
    classes: c.classes,
    choices: c.choices,
    granted: Object.keys(c.granted).toSorted(),
    inventory,
    exhaustion: c.exhaustion,
    conditions: Object.keys(c.conditions).toSorted(),
    active: activeOf(c),
    overrides: c.overrides,
    spells: Object.fromEntries(
      Object.entries(c.spells).map(([cls, s]) => [cls, { cantrips: Object.keys(s.cantrips).toSorted(), known: Object.keys(s.known).toSorted(), prepared: Object.keys(s.prepared).toSorted() }]),
    ),
  };
}

/** Whether `cause` has the entry an effect names: a spell it knows or could cast, a feature or one of its modes, an item it carries. */
function holds(engine: RulesEngine, packs: RulesPacks, cause: Character, entry: string): boolean {
  const id = packs.resolve(entry);
  if (id === null) return false;
  const resolve = (x: string): string | null => packs.resolve(x);
  const feature = packs.optionOf(id);
  if (feature !== null) return holds(engine, packs, cause, feature);
  if (Object.values(cause.spells).some((s) => [s.cantrips, s.known, s.prepared].some((list) => keysFor(list, id, resolve).length > 0))) return true;
  if (Object.values(cause.inventory).some((i) => resolve(i.entry) === id)) return true;
  const classes = new Set(cause.classes.map((cl) => packs.resolve(cl.class)));
  if (packs.spellClasses(id).some((cl) => classes.has(cl))) return true;
  const sheet = sheetOf(engine, packs, cause);
  return sheet !== null && ([...sheet.features, ...sheet.traits, ...sheet.feats].includes(id) || castsIt(sheet, id));
}

/** Whether the sheet gives the spell outside the lists a person fills: by a subclass, a species, a feat or a counter. */
function castsIt(sheet: DerivedSheet, spell: string): boolean {
  return (
    sheet.spellcasting.some((s) => s.ready.includes(spell)) ||
    sheet.grantedSpells.some((g) => g.spell === spell) ||
    sheet.resources.some((r) => r.spell === spell || r.casts?.includes(spell) === true)
  );
}

/** Effects put whose cause does not hold their entry (`effectSource`). */
function unheldSources(engine: RulesEngine, packs: RulesPacks, state: CampaignState, effects: readonly Effect[]): boolean {
  return effects.some((e) => {
    if (e.op !== 'put' || e.path[0] !== 'characters' || e.path[2] !== 'effects' || e.path.length !== 4) return false;
    const effect = e.value as unknown as ActiveEffect;
    if (effect.source.kind === 'custom' || effect.cause === null || !('character' in effect.cause)) return false;
    const cause = Object.hasOwn(state.characters, effect.cause.character) ? state.characters[effect.cause.character] : undefined;
    return cause !== undefined && !holds(engine, packs, cause, effect.source.entry);
  });
}

/** The entry whose die grows with the class, told by the sheet. */
const INSPIRATION: ContentId = 'srd52:feature/bard-bardic-inspiration';

/** The die the rules give for `entry` from `cause`; null when neither the packs nor the sheet say. */
function dieOf(engine: RulesEngine, packs: RulesPacks, cause: Character, entry: ContentId): Pick<RollDie, 'die'> & Partial<RollDie> | null {
  if (packs.resolve(entry) !== INSPIRATION) return packs.rollDie(entry);
  const die = sheetOf(engine, packs, cause)?.facts.find((f) => f.kind === 'bardicDie')?.params['die'];
  return typeof die === 'number' ? { die } : null;
}

/** New dice given by a character that are not what the rules give, or that the rules do not know (`effectDiffers`). */
function differingDice(engine: RulesEngine, packs: RulesPacks, state: CampaignState, effects: readonly Effect[]): boolean {
  return effects.some((e) => {
    if (e.op !== 'put' || e.prev !== null || e.path[0] !== 'characters' || e.path[2] !== 'effects' || e.path.length !== 4) return false;
    const { source, cause } = e.value as unknown as ActiveEffect;
    if (source.kind !== 'die' || cause === null || !('character' in cause)) return false;
    const giver = Object.hasOwn(state.characters, cause.character) ? state.characters[cause.character] : undefined;
    const rule = giver && dieOf(engine, packs, giver, source.entry);
    return !rule || source.sign !== 1 || source.die !== rule.die || (rule.on !== undefined && source.on.some((roll) => !rule.on?.includes(roll)));
  });
}

const LEVEL_COMMANDS: ReadonlySet<string> = new Set(['gainLevel', 'gainLevels']);

/** Levels gained beyond those the experience makes due, in a campaign that counts it (`levelNotDue`). */
function levelNotDue(state: CampaignState, next: CampaignState, type: string, ids: ReadonlySet<string>): boolean {
  if (state.campaign.settings.advancement !== 'experience' || !LEVEL_COMMANDS.has(type)) return false;
  return [...ids].some((id) => {
    const before = Object.hasOwn(state.characters, id) ? state.characters[id] : undefined;
    const after = Object.hasOwn(next.characters, id) ? next.characters[id] : undefined;
    return before !== undefined && after !== undefined && levelOf(after) - levelOf(before) > levelsDue(before);
  });
}

/**
 * The numbers of a giver that `effects` changed, put again on what it has in effect on others. An effect that never
 * kept any stays as it is.
 */
function refreshedGiven(engine: RulesEngine, packs: RulesPacks, next: CampaignState, changedIds: ReadonlySet<string>): Effect[] {
  return Object.values(next.characters).flatMap((holder) =>
    Object.entries(holder.effects).flatMap(([id, { source, cause, given }]): Effect[] => {
      if (!given || source.kind !== 'entry' || cause === null || !('character' in cause) || !changedIds.has(cause.character)) return [];
      const giver = Object.hasOwn(next.characters, cause.character) ? next.characters[cause.character] : undefined;
      const now = giver && givenOf(engine, packs, source.entry, giver).given;
      if (!now || canonicalJson(now as unknown as Json) === canonicalJson(given as unknown as Json)) return [];
      return [{ op: 'set', path: ['characters', holder.id, 'effects', id, 'given'], value: now as unknown as Json, prev: given as unknown as Json }];
    }),
  );
}

const signature = (w: RulesWarning): string => canonicalJson(w as unknown as Json);

/** Whether `w` is a limit already passed by as much or more: going back towards it breaks nothing. */
const eased = (before: readonly RulesWarning[], w: RulesWarning): boolean =>
  before.some((b) => b.code === w.code && b.params['max'] === w.params['max'] && typeof b.params['count'] === 'number' && typeof w.params['count'] === 'number' && w.params['count'] <= b.params['count']);

/** The warnings of `after` that `before` did not already have, counting repeats. */
function added(before: readonly RulesWarning[], after: readonly RulesWarning[]): RulesWarning[] {
  const seen = new Map<string, number>();
  for (const w of before) seen.set(signature(w), (seen.get(signature(w)) ?? 0) + 1);
  return after.filter((w) => {
    const left = seen.get(signature(w)) ?? 0;
    seen.set(signature(w), left - 1);
    return left <= 0 && !eased(before, w);
  });
}

function changed(effects: readonly Effect[]): Set<string> {
  return new Set(effects.flatMap((e) => (e.path[0] === 'characters' && e.path[1] !== undefined ? [e.path[1]] : [])));
}

export function createRulesCheck(engine: RulesEngine, packs: RulesPacks): RulesCheck {
  const warnings = (c: Character | undefined): readonly RulesWarning[] => (c ? engine.derive(toRules(c), packs).warnings : []);
  return (state, command, effects) => {
    const ids = changed(effects);
    if (ids.size === 0) return { hard: [], broken: [] };
    const broken = new Set<RuleId>([
      ...(unheldSources(engine, packs, state, effects) ? ['effectSource'] : []),
      ...(differingDice(engine, packs, state, effects) ? ['effectDiffers'] : []),
    ]);
    const next = applyEffects(state as unknown as Record<string, unknown>, effects) as unknown as CampaignState;
    if (levelNotDue(state, next, command.type, ids)) broken.add('levelNotDue');
    const hard: Reason[] = [];
    const isHard = (code: string): boolean => HARD.has(code) && !(command.type === 'importCharacter' && CARRIED.has(code));
    for (const id of ids) {
      try {
        const before = Object.hasOwn(state.characters, id) ? state.characters[id] : undefined;
        const after = Object.hasOwn(next.characters, id) ? next.characters[id] : undefined;
        for (const w of added(warnings(before), warnings(after))) {
          if (isHard(w.code)) hard.push({ code: w.code, params: w.params });
          else if (!INFORMATIVE.has(w.code)) broken.add(RULE_IDS[w.code] ?? w.code);
        }
      } catch (error) {
        if (!(error instanceof RulesError)) throw error;
        hard.push({ code: 'badCharacter' });
      }
    }
    return { hard, broken: [...broken], follows: refreshedGiven(engine, packs, next, ids) };
  };
}

/** The copy of the item `entry` that its charges are taken from: of those worn, the first with some left. */
function chargedItem(c: Character, r: ResourceSheet, packs: RulesPacks): string | undefined {
  if (r.entry === undefined || r.fills === 'play' || r.id !== `uses:${r.entry}` || packs.charges(r.entry) === null) return undefined;
  const worn = Object.keys(c.inventory).toSorted().filter((id) => {
    const item = c.inventory[id];
    return item !== undefined && item.equipped && packs.resolve(item.entry) === r.entry && (item.attuned || !packs.attunement(item.entry));
  });
  return worn.find((id) => (c.inventory[id]?.used ?? 0) < r.max) ?? worn[0];
}

/** The sheet with where each counter is saved: on an item, or under an id that is not the live one. */
function withStored(sheet: DerivedSheet, c: Character, packs: RulesPacks): DerivedSheet {
  const liveOf = (id: string): string => counterAmong(packs.counter(id), sheet.resources);
  const resources = sheet.resources.map((r): ResourceSheet => {
    const item = chargedItem(c, r, packs);
    if (item !== undefined) {
      const regains = packs.charges(r.entry ?? '')?.regains ?? null;
      return { ...r, item, ...(regains !== null && { regains }) };
    }
    const [stored] = keysFor(c.resources, r.id, liveOf);
    return stored === undefined || stored === r.id ? r : { ...r, stored };
  });
  return { ...sheet, resources };
}

/** The derived sheet of one character, or null when the engine cannot derive it. */
export function sheetOf(engine: RulesEngine, packs: RulesPacks, character: Character): DerivedSheet | null {
  try {
    return withStored(engine.derive(toRules(character), packs), character, packs);
  } catch (error) {
    if (!(error instanceof RulesError)) throw error;
    return null;
  }
}

/** The numbers of `giver` to keep on an effect of `entry` put on somebody else, as `ActiveEffect.given`. */
export function givenOf(engine: RulesEngine, packs: RulesPacks, entry: string, giver: Character | null): { readonly given?: Given | null } {
  try {
    const given = engine.given(entry, giver && toRules(giver), packs);
    return given === undefined ? {} : { given };
  } catch (error) {
    if (!(error instanceof RulesError)) throw error;
    return { given: null };
  }
}

/**
 * The derived sheets of a state, for the views. A character the engine cannot derive is left out. Characters are
 * immutable, so a sheet is derived again only when its character changed.
 */
export function createSheetDeriver(engine: RulesEngine, packs: RulesPacks): (state: CampaignState) => Readonly<Record<CharacterId, DerivedSheet>> {
  const cache = new WeakMap<Character, DerivedSheet | null>();
  const cached = (c: Character): DerivedSheet | null => {
    if (cache.has(c)) return cache.get(c) ?? null;
    const sheet = sheetOf(engine, packs, c);
    cache.set(c, sheet);
    return sheet;
  };
  return (state) => {
    const out: Record<CharacterId, DerivedSheet> = {};
    for (const [id, c] of Object.entries(state.characters)) {
      const sheet = cached(c);
      if (sheet) out[id] = sheet;
    }
    return out;
  };
}
