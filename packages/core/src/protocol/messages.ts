// Messages. What a table receives from a client is validated strictly.
import * as v from 'valibot';
import { canonicalBytes } from '../encoding/json.ts';
import type { Command, CommandKey, LogPoint } from '../log/types.ts';
import type { Genesis, Lease, Rotation, SignedGrant, SignedRevocation } from '../trust/types.ts';
import type { CommandResult, HistoryEntry, View } from '../views/types.ts';
import type { JsonPatchOp } from '../views/patch.ts';
import { MAX_CLIENT_MESSAGE } from './frames.ts';

export const PROTOCOL_VERSION = 1;
export const MAX_COMMANDS_PER_SUBMIT = 64;
/** Bytes of the commands of one `submit`, with room for the message around them. */
export const MAX_SUBMIT_BYTES = MAX_CLIENT_MESSAGE - 1024;
/** Bytes of a pack in one `pack` message, before base64url. */
export const PACK_PART = 256 * 1024;
/** Parts the table sends for one `pack` request; the client asks for the next ones after the last. */
export const PACK_WINDOW = 16;
/** 256 MiB: larger packs are refused by the client. */
export const MAX_PACK_PARTS = 1024;

const key = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));
const id = v.pipe(v.string(), v.minLength(1), v.maxLength(100));
const point = v.strictObject({ epoch: id, seq: v.pipe(v.number(), v.integer(), v.minValue(1)) });
const protocolRange = v.pipe(v.tuple([v.number(), v.number()]), v.check(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a <= b));

const helloSchema = v.strictObject({
  protocol: protocolRange,
  campaign: id,
  /** The device's Ed25519 key; its X25519 form must be the Noise static key. */
  key,
  secret: v.optional(v.pipe(v.string(), v.maxLength(64))),
  /** Shown to the DM with a waiting request. */
  name: v.optional(v.pipe(v.string(), v.maxLength(100))),
  known: v.nullable(point),
  outbox: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type Hello = v.InferOutput<typeof helloSchema>;

const commandSchema = v.looseObject({
  v: v.number(),
  id: v.strictObject({ dev: key, nonce: v.pipe(v.string(), v.maxLength(22)) }),
  campaign: v.string(),
  type: v.pipe(v.string(), v.maxLength(64)),
  args: v.record(v.string(), v.unknown()),
  base: point,
  at: v.string(),
  sig: v.string(),
});

/** The bytes a command takes in a message. */
export const commandBytes = (command: Command): number => canonicalBytes(command).length;

/** Why a table would close the connection over this command instead of answering it; null when it would not. */
export function commandProblem(command: Command): 'unreadable' | 'tooBig' | null {
  if (!v.safeParse(commandSchema, command).success) return 'unreadable';
  return commandBytes(command) > MAX_SUBMIT_BYTES ? 'tooBig' : null;
}

const clientSchema = v.variant('t', [
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('submit'), commands: v.pipe(v.array(commandSchema), v.minLength(1), v.maxLength(MAX_COMMANDS_PER_SUBMIT)) }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('ack'), at: point }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('resync') }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('history'), before: v.nullable(point) }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('pack'), hash: key, from: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_PACK_PARTS)) }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('ready') }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('ping') }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('pong') }),
  v.strictObject({ p: v.literal(PROTOCOL_VERSION), t: v.literal('bye') }),
]);
type WithCommands<T> = T extends { commands: unknown } ? Omit<T, 'commands'> & { readonly commands: readonly Command[] } : T;
export type ClientMessage = WithCommands<v.InferOutput<typeof clientSchema>>;

export interface Welcome {
  readonly protocol: number
  readonly admission: 'member' | 'waiting'
  readonly campaign: string
  readonly lease: Lease
  readonly genesis: Genesis
  readonly rotations: readonly Rotation[]
  readonly grants: readonly SignedGrant[]
  readonly revocations: readonly SignedRevocation[]
}

export interface Refusal {
  readonly protocol: number
  readonly admission: 'refused'
}

export interface ViewPatch {
  readonly from: LogPoint | null
  readonly to: LogPoint | null
  readonly ops: readonly JsonPatchOp[]
}

export type TableMessage =
  | { readonly p: number, readonly t: 'view', readonly view: View, readonly results: readonly CommandResult[] }
  | { readonly p: number, readonly t: 'patch', readonly patch: ViewPatch, readonly results: readonly CommandResult[] }
  | { readonly p: number, readonly t: 'admitted' }
  | { readonly p: number, readonly t: 'error', readonly code: string, readonly command?: CommandKey, readonly pack?: string, readonly history?: true }
  /** The entries just before `before`, oldest first; `more` when there are older ones. */
  | { readonly p: number, readonly t: 'history', readonly before: LogPoint | null, readonly entries: readonly HistoryEntry[], readonly more: boolean }
  /** Part `part` of `parts` of the pack `hash`, its bytes in base64url. */
  | { readonly p: number, readonly t: 'pack', readonly hash: string, readonly part: number, readonly parts: number, readonly data: string }
  | { readonly p: number, readonly t: 'closing', readonly reason: string }
  | { readonly p: number, readonly t: 'ping' }
  | { readonly p: number, readonly t: 'pong' };

export class ProtocolError extends Error {
  override readonly name = 'ProtocolError';
}

const parse = <S extends v.GenericSchema>(schema: S, value: unknown, what: string): v.InferOutput<S> => {
  const parsed = v.safeParse(schema, value);
  if (!parsed.success) throw new ProtocolError(`bad ${what}: ${parsed.issues[0]?.message ?? 'invalid'}`);
  return parsed.output;
};

export const parseHello = (value: unknown): Hello => parse(helloSchema, value, 'hello');
export const parseClientMessage = (value: unknown): ClientMessage => parse(clientSchema, value, 'message') as ClientMessage;
