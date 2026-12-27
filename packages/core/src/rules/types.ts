// The rules engine behind our own interface. The rest of the app knows only these types; the engine's
// own character model stays inside the adapter.

import type { Skipped } from '../packs/engine.ts';

export type ContentId = string;
export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

/** The choices of a character that the engine computes from. */
export interface RulesCharacter {
  readonly id: string;
  readonly species: ContentId;
  readonly background: ContentId | null;
  /** Base scores; bonuses are derived. */
  readonly abilities: Readonly<Record<AbilityKey, number>>;
  readonly classes: readonly {
    readonly class: ContentId;
    readonly subclass: ContentId | null;
    readonly levels: number;
    /** Hit points gained at each level of this class, rolled or average. */
    readonly hpRolls: readonly number[];
  }[];
  /**
   * Picks for the choices the engine asks about, keyed `<entry id>/<choice id>`, plus `feats` (ids of feats taken)
   * and `asi` (one list of abilities per ability score improvement).
   */
  readonly choices?: Readonly<Record<string, unknown>>;
  /** Feats, features and traits the character has from nothing it chose. */
  readonly granted?: readonly ContentId[];
  /** What the character carries. Only what is equipped, and attuned when the item asks for it, takes effect. */
  readonly inventory?: readonly RulesItem[];
  /** Levels of exhaustion, 0 to 6. */
  readonly exhaustion?: number;
  /** The conditions it has; only passive Perception counts them. */
  readonly conditions?: readonly ContentId[];
  /** What is in effect on the character now. */
  readonly active?: readonly RulesActive[];
  /** Values forced by the DM, by override key, with the value the derivation gave when they were set. */
  readonly overrides?: Readonly<Record<string, { readonly value: number, readonly computed: number }>>;
  /** Spells held, by class. */
  readonly spells?: Readonly<Record<ContentId, RulesSpells>>;
}

/** The spells of one class: cantrips, known spells (or a spellbook) and those prepared. */
export interface RulesSpells {
  readonly cantrips: readonly ContentId[];
  readonly known: readonly ContentId[];
  readonly prepared: readonly ContentId[];
}

/**
 * The numbers of who gives an effect to somebody else, only those its entry reads: the ally's device has no sheet of the
 * giver. `classLevels` is by class.
 */
export interface Given {
  readonly level?: number;
  readonly classLevels?: Readonly<Record<ContentId, number>>;
  readonly proficiency?: number;
  readonly modifiers?: Readonly<Partial<Record<AbilityKey, number>>>;
}

/** An active effect as the engine counts it. Dice are not counted: they are rolled. */
export type RulesActive =
  /** An entry of the packs in effect; `item` is the entry of the weapon a spell is on, `given` as in the state's effect. */
  | { readonly kind: 'entry', readonly entry: ContentId, readonly level: number | null, readonly item: ContentId | null, readonly given?: Given | null }
  | { readonly kind: 'custom', readonly id: string, readonly changes: readonly RulesChange[] };

export type RulesChange =
  | { readonly kind: 'modifier', readonly target: 'ac' | 'attack' | 'damage' | 'save' | 'check' | 'initiative' | 'speed' | 'spellAttack' | 'spellDc' | 'hpMax', readonly value: number }
  | { readonly kind: 'defense', readonly defense: 'resistance' | 'immunity' | 'vulnerability', readonly damage: string };

/** A number of the sheet that can be taken apart. */
export type ExplainTarget =
  | { readonly kind: 'ac' | 'initiative' | 'speed' | 'passivePerception' }
  | { readonly kind: 'spellDc' | 'spellAttack', readonly class: ContentId }
  | { readonly kind: 'save', readonly ability: AbilityKey }
  | { readonly kind: 'skill', readonly id: ContentId }
  | { readonly kind: 'attack', readonly source: ContentId };

/** A number and what it is made of, as the derivation computes it. */
export interface Explained {
  /** The number the sheet shows. */
  readonly total: number;
  /** Forced by the DM: the parts say what the derivation gives. */
  readonly forced: boolean;
  readonly parts: readonly {
    readonly part: 'base' | 'armor' | 'shield' | 'ability' | 'feature' | 'proficiency' | 'expertise' | 'halfProficiency' | 'enhancement' | 'advantage' | 'disadvantage' | 'other';
    readonly value: number;
    /** An entry id or an ability, for the words of the part. */
    readonly ref: string | null;
  }[];
}

export interface RulesItem {
  readonly item: ContentId;
  readonly quantity: number;
  readonly equipped: boolean;
  readonly attuned: boolean;
}

/** One list a class picks spells for: how many, the valid picks, and what it may pick from. */
export interface SpellPickSheet {
  readonly allowed: number;
  readonly chosen: readonly ContentId[];
  readonly pool: readonly ContentId[];
  /**
   * Spells of the pool, not chosen here, that the character has from somewhere else (a feat, a species, another class): a
   * second pick would be wasted. Empty when the list could not be filled without them.
   */
  readonly held: readonly ContentId[];
}

export interface SpellcastingSheet {
  readonly class: ContentId;
  readonly ability: AbilityKey;
  readonly saveDc: number;
  readonly attackBonus: number;
  /** How the class holds spells: it knows them, prepares them, or prepares them from a book. */
  readonly preparation: 'known' | 'prepared' | 'spellbook';
  /** The highest spell level the class can take now. */
  readonly maxSpellLevel: number;
  readonly cantrips: SpellPickSheet | null;
  /** Known spells, or the spellbook. */
  readonly known: SpellPickSheet | null;
  readonly prepared: SpellPickSheet | null;
  /** Given by the subclass, prepared and counted against no limit. */
  readonly alwaysPrepared: readonly ContentId[];
  /** What the class can cast now: cantrips, known or prepared spells, and those always prepared. */
  readonly ready: readonly ContentId[];
}

export interface RulesWarning {
  readonly code: string;
  readonly params: Readonly<Record<string, string | number>>;
}

/** A limited-use feature: uses between rests. */
export interface ResourceSheet {
  readonly id: string;
  /** The id the character's uses are saved under, when it is one retired since. */
  readonly stored?: string;
  /** The item whose charges these are, which keeps those spent; of several copies, the first with some left. */
  readonly item?: string;
  readonly max: number;
  readonly recovery: 'short' | 'long';
  /** What a long rest gives back, as dice, when it is not all of them. */
  readonly regains?: string;
  /** It starts empty, is filled in play and emptied by its rest; absent: it starts full. */
  readonly fills?: 'play';
  /** With `long`, the uses a short rest gives back all the same. */
  readonly shortRegain?: number;
  /** A use that casts this spell without a slot (a feat, a trait, an item). */
  readonly spell?: ContentId;
  /** Spells one use of this casts without a slot, whichever is chosen; absent when there are none. */
  readonly casts?: readonly ContentId[];
  /** What is counted (`rage`, `focus`); `feature` for the uses of one entry. */
  readonly kind: string;
  /** The entry the uses belong to, when they are one entry's. */
  readonly entry?: ContentId;
  /** Features of the sheet whose use takes one of these (Rage); absent when there are none. */
  readonly counts?: readonly ContentId[];
  /** Points spent some at a time, so using the entry alone does not say how many. */
  readonly pool?: true;
}

export interface CheckSheet {
  readonly bonus: number;
  readonly proficient: boolean;
}

/** How much of the proficiency bonus a skill gets: none, half, all of it or twice. */
export type ProficiencyLevel = 'none' | 'half' | 'proficient' | 'expertise';

/** An advantage or a disadvantage on a roll, and the entry it comes from. */
export interface RollSource {
  readonly mode: 'advantage' | 'disadvantage';
  readonly source: ContentId;
}

export interface SkillSheet extends CheckSheet {
  readonly level: ProficiencyLevel;
  readonly id: ContentId;
  readonly ability: AbilityKey;
  /** From features and what is worn; the conditions of the character are not counted. */
  readonly rolls: readonly RollSource[];
}

export interface DamageSheet {
  readonly dice: string;
  readonly bonus: number;
  /** A damage type id. */
  readonly type: string;
}

/** One way the character attacks: a weapon carried, an unarmed strike, a natural weapon, a weapon a feature makes. */
export interface AttackSheet {
  /** The item's entry, or the feature's for a weapon a feature makes; null for the unarmed strike. */
  readonly source: ContentId | null;
  readonly kind: 'weapon' | 'unarmed' | 'natural' | 'feature';
  readonly ability: AbilityKey;
  readonly attackBonus: number;
  readonly proficient: boolean;
  readonly damage: DamageSheet | null;
  /** With both hands (a versatile weapon). */
  readonly twoHandedDamage: DamageSheet | null;
  readonly ranged: boolean;
  /** In feet. */
  readonly range: { readonly normal: number, readonly long: number | null };
  readonly properties: readonly ContentId[];
  /** The mastery property the character can use with it. */
  readonly mastery: ContentId | null;
  readonly offHand: boolean;
  readonly magical: boolean;
}

export interface GrantedSpellSheet {
  readonly spell: ContentId;
  /** The entries that give it: a trait, a feat, a feature. Empty when what gives it is none of the character's own. */
  readonly from: readonly ContentId[];
  /** Cast without a slot as often as wanted. */
  readonly atWill: boolean;
  readonly casting: { readonly ability: AbilityKey, readonly saveDc: number, readonly attackBonus: number } | null;
}

/** What a pick of a choice gives. */
export type ChoiceGrant = 'proficiency' | 'language' | 'spell' | 'trait' | 'abilityBonus' | 'expertise' | 'feat' | 'mastery' | 'size' | 'spellAbility';

/** One option of a choice: the value stored when it is picked, and the entry that names it, when one does. */
export interface ChoiceOption {
  /** What `choices[key]` holds once picked: an entry id, `skill:<slug>`, a language slug, an ability key. */
  readonly value: string;
  /** The entry that names the option (a skill, a language, a feat), for its text; null for an ability or a size. */
  readonly entry: ContentId | null;
  /** False when the character lacks what the option asks for (a level, a feature, a score). */
  readonly met: boolean;
}

/** A choice offered by a species, a background, a class, a feature or a feat, with what is picked. */
export interface ChoiceSheet {
  /** `<entry id>/<choice id>`: where the picks are stored in `choices`. */
  readonly key: string;
  /** The entry that offers the choice. */
  readonly source: ContentId;
  readonly grants: ChoiceGrant;
  /** How many options to pick. */
  readonly choose: number;
  /** For an ability bonus, how much each pick adds. */
  readonly value: number | null;
  readonly options: readonly ChoiceOption[];
  /** The picks the engine counts, as stored values. */
  readonly selected: readonly string[];
  /** Options of a spell choice that the character has already, as `SpellPickSheet.held`; empty for any other. */
  readonly held: readonly string[];
  /** Picks still to make. */
  readonly remaining: number;
}

/** The ability score improvements of the class levels: each is +2/+1+1 (`choices.asi`) or a feat (`choices.feats`). */
export interface ImprovementsSheet {
  readonly available: number;
  readonly used: number;
  /** Feats the character can take for an improvement now: prerequisites met, not taken. */
  readonly feats: readonly ContentId[];
}

/** What the engine derives. Never stored: recomputed from the choices (architecture, "who stores what"). */
export interface DerivedSheet {
  readonly level: number;
  readonly proficiencyBonus: number;
  /** `hitDice`: how many of each die (`d8`) the levels give. */
  readonly hitPoints: { readonly max: number, readonly hitDice: Readonly<Record<string, number>> };
  /** Scores with every bonus. */
  readonly abilities: Readonly<Record<AbilityKey, { readonly score: number, readonly modifier: number }>>;
  readonly abilityModifiers: Readonly<Record<AbilityKey, number>>;
  readonly saves: Readonly<Record<AbilityKey, CheckSheet>>;
  readonly skills: readonly SkillSheet[];
  readonly passivePerception: number;
  readonly initiative: number;
  /** As the `rolls` of a skill. */
  readonly initiativeRolls: readonly RollSource[];
  /** Walking speed in feet; null without a species. */
  readonly speed: number | null;
  /** Other speeds in feet: climb, swim, fly, burrow. */
  readonly movement: Readonly<Record<string, number>>;
  /** Senses with their range in feet. */
  readonly senses: Readonly<Record<string, number>>;
  readonly size: string | null;
  /** Ids of what the character is proficient with, by kind. */
  readonly proficiencies: Readonly<Record<'armor' | 'weapon' | 'tool' | 'language', readonly string[]>>;
  readonly armorClass: number;
  readonly attacks: readonly AttackSheet[];
  readonly attacksPerAction: number;
  /** Attuned items, and how many may be. */
  readonly attunement: { readonly used: number, readonly max: number };
  /** Class and subclass features, species traits and feats, by id. */
  readonly features: readonly ContentId[];
  readonly traits: readonly ContentId[];
  readonly feats: readonly ContentId[];
  readonly conditionImmunities: readonly ContentId[];
  /** Shared slots of spell levels 1 to 9. */
  readonly spellSlots: readonly number[];
  /** Pact Magic slots kept apart from the shared ones (a warlock with another casting class). */
  readonly pactSlots: { readonly level: number, readonly count: number } | null;
  /** The slots a short rest gives back: all of them (a warlock alone), the pact ones, or none. */
  readonly shortRestSlots: 'all' | 'pact' | 'none';
  readonly resources: readonly ResourceSheet[];
  /** The numbers of a class worth seeing during play: sneak attack dice, a save DC (`sneakAttack`, `focusSaveDc`). */
  readonly facts: readonly { readonly kind: string, readonly params: Readonly<Record<string, string | number>> }[];
  /** The lowest roll of the d20 that is a critical hit with weapons. */
  readonly critRange: number;
  /** The numbers an entry shows (`dc`, `dice`), by entry. */
  readonly featureValues: Readonly<Record<ContentId, readonly { readonly name: string, readonly value: string }[]>>;
  /** What using an entry takes from a counter of `resources`, by entry; `own`: its own uses count too (`first`: the cost only once they are gone). */
  readonly spends: Readonly<Record<ContentId, { readonly cost: number, readonly resource: string, readonly own?: 'first' | 'too' }>>;
  /** Spells given by a species, a feat or a feature, with their numbers when the entry names their ability. */
  readonly grantedSpells: readonly GrantedSpellSheet[];
  readonly spellcasting: readonly SpellcastingSheet[];
  readonly defenses: Readonly<Record<'resistance' | 'immunity' | 'vulnerability', readonly string[]>>;
  /** Every choice the character's entries offer, open or made. */
  readonly choices: readonly ChoiceSheet[];
  readonly improvements: ImprovementsSheet;
  /** Classes that have reached their subclass level and have none. */
  readonly subclassDue: readonly ContentId[];
  /**
   * The values forced by the DM, by override key: the forced value, and what the derivation gives now without
   * active effects. The sheet's fields already show the forced value plus the active effects.
   */
  readonly overridden: Readonly<Record<string, { readonly value: number, readonly computed: number }>>;
  readonly warnings: readonly RulesWarning[];
}

/** Packs parsed and indexed by one engine; opaque to everyone else. */
export interface RulesPacks {
  readonly engine: string;
  /** The live ids of the loaded packs. */
  readonly ids: ReadonlySet<ContentId>;
  /** The live id an id stands for, through the packs' aliases, or null. */
  resolve(id: ContentId): ContentId | null;
  /** The live id of a counter named by an entry or a class retired since; itself for any other. */
  counter(id: string): string;
  /** Sides of the hit die of a class, or null when the id is not a class. */
  hitDie(id: ContentId): number | null;
  /** Whether an item asks for attunement before its magic works. */
  attunement(id: ContentId): boolean;
  /** How the charges of an item come back, or null when the packs count none. */
  charges(id: ContentId): ChargesFacts | null;
  /** The classes whose spell list has the spell; empty for anything else. */
  spellClasses(id: ContentId): readonly ContentId[];
  /** What casting the spell needs to know, or null when the id is not a spell. */
  spell(id: ContentId): SpellFacts | null;
  /** The die that an entry in effect adds to rolls, or null when it adds none. */
  rollDie(id: ContentId): RollDie | null;
  /** When a feature, trait or feat gives Heroic Inspiration by itself or null. */
  heroicInspiration(id: ContentId): InspirationGrant | null;
  /** How the modes of a feature work, or null when it has none. */
  modes(id: ContentId): ModesFacts | null;
  /** The feature an `option` entry belongs to, or null for anything else. */
  optionOf(id: ContentId): ContentId | null;
  /** The feature whose modes a counter lives with: it is emptied when the last of them ends. */
  livesWith(resource: string): ContentId | null;
  /** Whether a condition leaves who has it Incapacitated. */
  incapacitates(id: ContentId): boolean;
  /** Whether a feature is used in the casting of a spell, with its cost. */
  withSpell(id: ContentId): boolean;
  /** The items a feature makes, or null when it makes none. */
  makes(id: ContentId): MakesFacts | null;
  /** What of the packs does not count, for the DM: a name no pack has any more, or a fact the entry has got since. */
  readonly skipped: readonly Skipped[];
}

export interface ChargesFacts {
  readonly recovery: 'short' | 'long';
  /** With `long`, the charges a short rest gives back all the same. */
  readonly shortRegain?: number;
  /** Dice for what a long rest gives back; null when it gives them all. */
  readonly regains: string | null;
}

export interface RollDie {
  readonly die: number;
  readonly on: readonly ('attack' | 'save' | 'check')[];
}

/** The modes of a feature: its `option` entries, put on as active effects. */
export interface ModesFacts {
  /** How many can be on at once. */
  readonly max: number;
  /** What a screen proposes; the command carries what was chosen. */
  readonly duration: { readonly rounds: number, readonly at: 'start' | 'end' } | null;
  readonly lasts: 'shortRest' | 'longRest' | 'removed';
  /** When the feature's cost is taken: every time, only with no mode to replace, or only to replace one. */
  readonly pays: 'always' | 'start' | 'change';
  /** An entry that makes replacing a mode free for who holds it. */
  readonly freeChangeWith: ContentId | null;
  readonly options: readonly ContentId[];
}

/** The items a feature makes: each takes the feature's cost, or a slot. */
export interface MakesFacts {
  readonly items: readonly ContentId[];
  /** The rest of who made them that takes them away. */
  readonly lasts: 'shortRest' | 'longRest';
  /** The lowest level of a spell slot that makes one; null when none does. */
  readonly slot: number | null;
}

/** A long rest gives it; or the character gives it to themselves at the start of their turn in a fight. */
export type InspirationGrant = 'longRest' | 'turnStart';

export interface SpellFacts {
  /** 0 for a cantrip. */
  readonly level: number;
  readonly ritual: boolean;
  readonly concentration: boolean;
  /** Whether it changes numbers or rolls of who it is in effect on, as far as the packs say. */
  readonly affects: boolean;
}

/** The counters of a character that play changes, as the state keeps them. */
export interface PlayCounters {
  readonly damage: number;
  readonly temp: number;
  readonly deathSaves: { readonly successes: number, readonly failures: number };
  readonly exhaustion: number;
  /** By die, `d8`. */
  readonly hitDiceUsed: Readonly<Record<string, number>>;
  /** By spell level, `1` to `9`. */
  readonly slotsUsed: Readonly<Record<string, number>>;
  readonly pactUsed: number;
  readonly resourcesUsed: Readonly<Record<string, number>>;
}

/** The rules of play: each returns the counters after the change. Pure. */
export interface PlayRules {
  /** `critical`: at 0 hit points it is two failed death saves, not one. */
  damage(play: PlayCounters, sheet: DerivedSheet, amount: number, critical: boolean): PlayCounters;
  /** A death save: `natural` is the number on the d20; exhaustion counts by itself, `bonus` is the rest. */
  deathSave(play: PlayCounters, sheet: DerivedSheet, natural: number, bonus: number): PlayCounters;
  heal(play: PlayCounters, sheet: DerivedSheet, amount: number): PlayCounters;
  /** Temporary hit points do not add up: the higher stays. */
  tempHp(play: PlayCounters, amount: number): PlayCounters;
  /** One hit die spent: heals the roll plus the Constitution modifier. */
  spendHitDie(play: PlayCounters, sheet: DerivedSheet, die: string, rolled: number): PlayCounters;
  shortRest(play: PlayCounters, sheet: DerivedSheet): PlayCounters;
  longRest(play: PlayCounters, sheet: DerivedSheet): PlayCounters;
  setExhaustion(play: PlayCounters, level: number): PlayCounters;
}

export interface RulesEngine {
  /** Name and pinned version, recorded in `epochStart.engine`. */
  readonly version: string;
  /** Validates and indexes pack files; throws RulesError on a malformed one. */
  loadPacks(packs: readonly unknown[]): RulesPacks;
  /** The derived sheet. Pure: no clock, no randomness, inputs untouched. */
  derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet;
  /**
   * The numbers of `giver` that the effects of `entry` read on somebody else: null when no character gives it, undefined
   * when they read none.
   */
  given(entry: ContentId, giver: RulesCharacter | null, packs: RulesPacks): Given | null | undefined;
  /** A number of the derived sheet taken apart; null when the sheet has no such number. */
  explain(character: RulesCharacter, packs: RulesPacks, target: ExplainTarget): Explained | null;
  readonly play: PlayRules;
}

export type RulesErrorCode = 'bad-pack' | 'bad-character' | 'engine';

export class RulesError extends Error {
  readonly code: RulesErrorCode;

  constructor(code: RulesErrorCode, message: string) {
    super(message);
    this.name = 'RulesError';
    this.code = code;
  }
}
