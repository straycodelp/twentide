// The formats of commands and of the facts that record them.
import type { Json } from '../encoding/json.ts';

/** An Ed25519 public key, base64url. */
export type Key = string;
export type DeviceId = Key;
export type EpochId = string;
export type CampaignId = string;
export type RuleId = string;
/** `${dev}/${n}` */
export type CommandKey = string;

export interface LogPoint {
  readonly epoch: EpochId;
  readonly seq: number;
}

export interface Roll {
  readonly expr: string;
  readonly results: readonly number[];
  readonly source: 'physical' | 'app' | 'table';
}

/** Shown through t(). */
export interface Reason {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface Command {
  /** Schema version of this command type. */
  readonly v: number;
  /** The device key and 16 random bytes in base64url, unique for the campaign's life. */
  readonly id: { readonly dev: DeviceId; readonly nonce: string };
  readonly campaign: CampaignId;
  readonly type: string;
  /** Validated against the type's schema by its handler. */
  readonly args: Readonly<Record<string, unknown>>;
  /** The confirmed view its author saw. */
  readonly base: LogPoint;
  readonly dice?: readonly Roll[];
  /** Author's clock, ISO 8601, informational only. */
  readonly at: string;
  /** Ed25519 by the device key over the canonical form without `sig`. */
  readonly sig: string;
}

export type UnsignedCommand = Omit<Command, 'sig'>;

/** Path segments, never a dotted string: content ids contain `/` and `:`. */
export type Path = readonly string[];

export type Effect =
  | { readonly op: 'add'; readonly path: Path; readonly by: number }
  | { readonly op: 'set'; readonly path: Path; readonly value: Json; readonly prev: Json }
  | { readonly op: 'put'; readonly path: Path; readonly value: Json; readonly prev: Json | null }
  | { readonly op: 'drop'; readonly path: Path; readonly prev: Json };

export type SystemFactType = 'epochStart' | 'epochEnd' | 'clamp' | 'mergeStart' | 'mergeEnd' | 'timerEnd';

/**
 * The content of a system fact. `epochStart` carries at least `table`, the key that signs the epoch.
 */
export interface SystemEvent {
  readonly type: SystemFactType;
  readonly [field: string]: Json;
}

export interface Fact {
  readonly epoch: EpochId;
  /** 1, 2, 3... within the epoch, no gaps. */
  readonly seq: number;
  /** Hash of the previous fact; for epochStart, the parent's hash, or the Genesis hash for the first epoch. */
  readonly prev: string;
  /** Schema version of the state the effects are written against. */
  readonly sv: number;
  /** Table clock, ms since 1970, informational. */
  readonly time: number;
  readonly kind: 'command' | 'system';
  /** The signed command, unchanged. */
  readonly command?: Command;
  readonly system?: SystemEvent;
  readonly status: 'accepted' | 'rejected' | 'pending';
  readonly reasons?: readonly Reason[];
  readonly resolves?: CommandKey;
  /** Empty unless accepted. */
  readonly effects: readonly Effect[];
  readonly rolls?: readonly Roll[];
  readonly exceptions?: readonly RuleId[];
  readonly amended?: Readonly<Record<string, unknown>>;
  /** The table key over the fact's hash. */
  readonly sig: string;
}

export type UnsignedFact = Omit<Fact, 'sig'>;
