// Platform ports for `core` and `table`. All methods are asynchronous so any host can implement them.
import type { Json } from '../encoding/json.ts';
import type { CommandKey, EpochId, Fact, LogPoint } from '../log/types.ts';
import type { Snapshot } from '../state/snapshot.ts';

export interface Storage {
  /** Stores the fact, and the snapshot when one is given, in one transaction; durable when it resolves. */
  append(fact: Fact, snapshot?: Snapshot): Promise<void>
  /**
   * The facts appended after `after` (all of them when null), in the order they were appended. Read a piece at a time:
   * a log may be longer than the memory, and others get their turn between two pieces.
   */
  facts(after: LogPoint | null): AsyncIterable<Fact>
  /** The last facts, oldest first: at most `count`, and `length` as JSON all together. */
  recentFacts(limit: { readonly count: number, readonly length: number }): Promise<Fact[]>
  lastFact(): Promise<Fact | null>
  /** The `epochStart` fact of `epoch`, or null. */
  epochStart(epoch: EpochId): Promise<Fact | null>
  /** The facts that recorded the command `key` or name it in `resolves`, in the order they were appended. */
  commandFacts(key: CommandKey): Promise<Fact[]>
  readSnapshot(): Promise<Snapshot | null>
  get(key: string): Promise<Json>
  put(key: string, value: Json): Promise<void>
  getPack(hash: string): Promise<Uint8Array | null>
  putPack(hash: string, bytes: Uint8Array): Promise<void>
}

/** What a reader of the whole log needs of the storage. */
export type Log = Pick<Storage, 'facts' | 'commandFacts'>;

export interface Clock {
  /** Milliseconds since 1970. */
  now(): Promise<number>
  /** Resolves once `ms` have passed. */
  wait(ms: number): Promise<void>
}

export interface Random {
  bytes(length: number): Promise<Uint8Array>
}

/** One connection: whole messages, in order. */
export interface Connection {
  send(message: Uint8Array): Promise<void>
  /** The next message, or null once the connection is closed. */
  receive(): Promise<Uint8Array | null>
  close(): Promise<void>
}

/** The side of a transport that takes connections. */
export interface Transport {
  /** The next connection, or null once the transport is closed. */
  accept(): Promise<Connection | null>
  close(): Promise<void>
}
