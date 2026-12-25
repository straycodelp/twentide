// The pieces the table's pipeline is built from.
import type { Json } from '../encoding/json.ts';
import type { Command, CommandKey, Effect, Fact, Path, Reason, Roll, RuleId } from '../log/types.ts';
import type { Dice } from '../rules/dice.ts';
import type { CampaignState, Category, CharacterId, PermissionValue, PersonId, Scope } from '../state/types.ts';
import type { Presented } from '../trust/types.ts';
import type { Trust } from '../trust/trust.ts';

export type Args = Readonly<Record<string, unknown>>;

/** A save a character must make to keep concentrating. */
export interface ConcentrationSave {
  readonly character: CharacterId
  readonly dc: number
}

export type HandlerResult =
  /**
   * `broken`: rules the handler itself finds broken, beside those the rules check finds. `capped`: the effects were cut
   * at a bound, said in the fact with the reason `capped`. `follows`: effects that come from `effects`, in the same
   * fact, which need no permission of their own. `saves`: the concentration saves the damage asks for, said in the fact
   * with the reason `concentration`.
   */
  | { readonly effects: readonly Effect[], readonly rolls?: readonly Roll[], readonly broken?: readonly RuleId[], readonly capped?: boolean, readonly follows?: readonly Effect[], readonly saves?: readonly ConcentrationSave[] }
  | { readonly reject: readonly Reason[] };

/**
 * One command type. `resolve` is pure: the same state, arguments and dice give the same result. It throws
 * `ArgsError` for arguments that do not fit the type's schema.
 */
export interface Handler {
  readonly category: Category | 'campaign'
  /** The schema version this table speaks; an older command is upgraded, a newer one waits. */
  readonly version: number
  readonly upgrade?: (fromVersion: number, args: Args) => Args
  /** `granted`: run again by the DM's approval of a pending command, against the state at that time. */
  readonly resolve: (state: CampaignState, args: Args, dice: Dice, by: Author, granted: boolean) => HandlerResult
  /** The highest a counter its effects touch may reach, null when it has none: an undo is capped there. */
  readonly limit?: (state: CampaignState, path: Path) => number | null
  /** The lowest a counter its effects touch may reach; zero when absent. An undo is capped there too. */
  readonly floor?: (state: CampaignState, path: Path) => number
  /** The category of these effects, when it depends on them (an effect written by hand is an override). */
  readonly categoryOf?: (state: CampaignState, effects: readonly Effect[]) => Category
  /** Whether an effect follows from another change and so does not count for the scope. */
  readonly consequential?: (effect: Effect, state: CampaignState) => boolean
  /** The character a command on the fight acts for: its effects on `combat` count in that character's scope. */
  readonly actingFor?: (state: CampaignState, args: Args) => CharacterId | null
}

/** The verified author of a command. */
export interface Author {
  readonly person: PersonId
  readonly isDm: boolean
}

/** A player's permission for a category and a scope. */
export type PermissionCheck = (state: CampaignState, person: PersonId, category: Category, scope: Scope) => PermissionValue;

/**
 * Hard limits reject; broken rules need the DM's approval. `follows`: changes elsewhere that come from the effects, in the
 * same fact, which need no permission of their own.
 */
export type RulesCheck = (
  state: CampaignState,
  command: Pick<Command, 'type' | 'args'>,
  effects: readonly Effect[],
) => { readonly hard: readonly Reason[], readonly broken: readonly RuleId[], readonly follows?: readonly Effect[] };

/** The parts of a fact that the pipeline decides. */
export interface Resolution {
  readonly status: Fact['status']
  readonly effects: readonly Effect[]
  readonly reasons?: readonly Reason[]
  readonly exceptions?: readonly RuleId[]
  readonly resolves?: CommandKey
  readonly rolls?: readonly Roll[]
  readonly amended?: Readonly<Record<string, Json>>
}

export type DropCode =
  | 'signature'
  | 'campaign'
  | 'device'
  | 'revoked'
  | 'member'
  /** Another command of this device already has this id: a broken or hostile signer. */
  | 'idReused'
  | 'rateLimited'
  /** Longer than a player's command may be. */
  | 'tooLong'
  /** Whoever runs the table lets the campaign be read only. */
  | 'readOnly'
  /** Whoever runs the table lets the campaign have no more players. */
  | 'playersLimit';

export type Outcome =
  | { readonly kind: 'record', readonly resolution: Resolution }
  /** Already recorded with the same content: `fact` is its latest outcome. */
  | { readonly kind: 'duplicate', readonly fact: Fact }
  /** Never logged; the author receives `error { code }`. */
  | { readonly kind: 'drop', readonly code: DropCode };

export interface PipelineInput {
  readonly state: CampaignState
  readonly command: Command
  readonly trust: Trust
  readonly presented: Presented
  readonly handlers: Readonly<Record<string, Handler>>
  readonly permission: PermissionCheck
  readonly rules: RulesCheck
  readonly dice: Dice
  /** The facts of the log for a command key: the one that recorded it and those whose `resolves` names it. What an undo inverts is in today's format. */
  readonly history: (key: CommandKey) => readonly Fact[]
}

/** Arguments that do not fit a command type's schema: the command is rejected with `invalidArgs`. */
export class ArgsError extends Error {
  override readonly name = 'ArgsError';
}
