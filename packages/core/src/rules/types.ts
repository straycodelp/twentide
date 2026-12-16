// The rules engine behind our own interface. The rest of the app knows only these types; the engine's
// own character model stays inside the adapter.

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
}

export interface SpellcastingSheet {
  readonly class: ContentId;
  readonly ability: AbilityKey;
  readonly saveDc: number;
  readonly attackBonus: number;
}

export interface RulesWarning {
  readonly code: string;
  readonly params: Readonly<Record<string, string | number>>;
}

/** What the engine derives. Never stored: recomputed from the choices (architecture, "who stores what"). */
export interface DerivedSheet {
  readonly level: number;
  readonly proficiencyBonus: number;
  readonly hitPoints: { readonly max: number };
  readonly armorClass: number;
  /** Shared slots of spell levels 1 to 9. */
  readonly spellSlots: readonly number[];
  readonly spellcasting: readonly SpellcastingSheet[];
  readonly defenses: Readonly<Record<'resistance' | 'immunity' | 'vulnerability', readonly string[]>>;
  readonly warnings: readonly RulesWarning[];
}

/** Packs parsed and indexed by one engine; opaque to everyone else. */
export interface RulesPacks {
  readonly engine: string;
  /** The live ids of the loaded packs. */
  readonly ids: ReadonlySet<ContentId>;
  /** The live id an id stands for, through the packs' aliases, or null. */
  resolve(id: ContentId): ContentId | null;
  /** Sides of the hit die of a class, or null when the id is not a class. */
  hitDie(id: ContentId): number | null;
}

export interface RulesEngine {
  /** Name and pinned version, recorded in `epochStart.engine`. */
  readonly version: string;
  /** Validates and indexes pack files; throws RulesError on a malformed one. */
  loadPacks(packs: readonly unknown[]): RulesPacks;
  /** The derived sheet. Pure: no clock, no randomness, inputs untouched. */
  derive(character: RulesCharacter, packs: RulesPacks): DerivedSheet;
}

export type RulesErrorCode = 'bad-pack' | 'unknown-content' | 'bad-character' | 'engine';

export class RulesError extends Error {
  readonly code: RulesErrorCode;

  constructor(code: RulesErrorCode, message: string) {
    super(message);
    this.name = 'RulesError';
    this.code = code;
  }
}
