// In-memory ports for tests. Storage keeps canonical JSON, so reads return copies.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { commandKey } from '../log/command.ts';
import type { CommandKey, EpochId, Fact, LogPoint } from '../log/types.ts';
import { seededBytes } from '../rules/dice.ts';
import type { Snapshot } from '../state/snapshot.ts';
import type { Clock, Connection, Random, Storage, Transport } from './types.ts';

const copy = <T>(value: T): T => JSON.parse(canonicalJson(value as Json)) as T;

export class MemoryStorage implements Storage {
  readonly #facts: string[] = [];
  readonly #points = new Map<string, number>();
  readonly #byCommand = new Map<CommandKey, number[]>();
  readonly #values = new Map<string, string>();
  readonly #packs = new Map<string, Uint8Array>();
  #snapshot: string | null = null;

  async append(fact: Fact, snapshot?: Snapshot): Promise<void> {
    const point = `${fact.epoch}:${fact.seq}`;
    if (this.#points.has(point)) throw new Error(`a fact is already stored at ${point}`);
    const text = canonicalJson(fact as unknown as Json);
    const taken = snapshot ? canonicalJson(snapshot as unknown as Json) : this.#snapshot;
    const index = this.#facts.push(text) - 1;
    this.#points.set(point, index);
    const keys = new Set([fact.command ? commandKey(fact.command) : null, fact.resolves ?? null]);
    for (const key of keys) if (key !== null) this.#byCommand.set(key, [...(this.#byCommand.get(key) ?? []), index]);
    this.#snapshot = taken;
  }

  async *facts(after: LogPoint | null): AsyncGenerator<Fact> {
    let start = 0;
    if (after) {
      const index = this.#points.get(`${after.epoch}:${after.seq}`);
      if (index === undefined) throw new Error(`no fact at ${after.epoch}:${after.seq}`);
      start = index + 1;
    }
    for (let i = start; i < this.#facts.length; i++) yield JSON.parse(this.#facts[i] as string) as Fact;
  }

  async recentFacts({ count, length }: { readonly count: number, readonly length: number }): Promise<Fact[]> {
    const texts: string[] = [];
    let left = length;
    for (const text of this.#facts.toReversed().slice(0, count)) {
      left -= text.length;
      if (left < 0) break;
      texts.unshift(text);
    }
    return texts.map((text) => JSON.parse(text) as Fact);
  }

  async lastFact(): Promise<Fact | null> {
    const text = this.#facts.at(-1);
    return text === undefined ? null : (JSON.parse(text) as Fact);
  }

  async epochStart(epoch: EpochId): Promise<Fact | null> {
    const index = this.#points.get(`${epoch}:1`);
    return index === undefined ? null : (JSON.parse(this.#facts[index] as string) as Fact);
  }

  async commandFacts(key: CommandKey): Promise<Fact[]> {
    return (this.#byCommand.get(key) ?? []).map((index) => JSON.parse(this.#facts[index] as string) as Fact);
  }

  async readSnapshot(): Promise<Snapshot | null> {
    return this.#snapshot === null ? null : (JSON.parse(this.#snapshot) as Snapshot);
  }

  async get(key: string): Promise<Json> {
    const text = this.#values.get(key);
    return text === undefined ? null : (JSON.parse(text) as Json);
  }

  async put(key: string, value: Json): Promise<void> {
    this.#values.set(key, canonicalJson(copy(value)));
  }

  async getPack(hash: string): Promise<Uint8Array | null> {
    return this.#packs.get(hash)?.slice() ?? null;
  }

  async putPack(hash: string, bytes: Uint8Array): Promise<void> {
    this.#packs.set(hash, bytes.slice());
  }
}

/** Time passes only when a test says so. */
export class ManualClock implements Clock {
  #now: number;
  #waiting: { readonly due: number, readonly done: () => void }[] = [];

  constructor(start = 0) {
    this.#now = start;
  }

  async now(): Promise<number> {
    return this.#now;
  }

  wait(ms: number): Promise<void> {
    return new Promise((done) => this.#waiting.push({ due: this.#now + ms, done }));
  }

  async advance(ms: number): Promise<void> {
    this.#now += ms;
    const due = this.#waiting.filter((w) => w.due <= this.#now);
    this.#waiting = this.#waiting.filter((w) => w.due > this.#now);
    for (const w of due) w.done();
  }
}

/** Repeatable bytes from a seed. Tests only. */
export class SeededRandom implements Random {
  readonly #next: (length: number) => Uint8Array;

  constructor(seed: number) {
    this.#next = seededBytes(new Uint8Array(32).fill(seed));
  }

  async bytes(length: number): Promise<Uint8Array> {
    return this.#next(length);
  }
}

/** Messages waiting for a reader, or readers waiting for a message; `end` answers every reader with null. */
class Mailbox<T> {
  readonly #items: T[] = [];
  readonly #readers: ((item: T | null) => void)[] = [];
  #ended = false;

  get ended(): boolean {
    return this.#ended;
  }

  put(item: T): void {
    const reader = this.#readers.shift();
    if (reader) reader(item);
    else this.#items.push(item);
  }

  take(): Promise<T | null> {
    const item = this.#items.shift();
    if (item !== undefined) return Promise.resolve(item);
    if (this.#ended) return Promise.resolve(null);
    return new Promise((done) => this.#readers.push(done));
  }

  end(): void {
    this.#ended = true;
    for (const reader of this.#readers.splice(0)) reader(null);
  }
}

function memoryPair(): [Connection, Connection] {
  const toFirst = new Mailbox<Uint8Array>();
  const toSecond = new Mailbox<Uint8Array>();
  const end = (inbox: Mailbox<Uint8Array>, outbox: Mailbox<Uint8Array>): Connection => ({
    async send(message) {
      if (outbox.ended) throw new Error('the connection is closed');
      outbox.put(message.slice());
    },
    receive: () => inbox.take(),
    async close() {
      inbox.end();
      outbox.end();
    },
  });
  return [end(toFirst, toSecond), end(toSecond, toFirst)];
}

export class MemoryTransport implements Transport {
  readonly #incoming = new Mailbox<Connection>();

  /** The client's end of a new connection. */
  async connect(): Promise<Connection> {
    if (this.#incoming.ended) throw new Error('the transport is closed');
    const [client, server] = memoryPair();
    this.#incoming.put(server);
    return client;
  }

  accept(): Promise<Connection | null> {
    return this.#incoming.take();
  }

  async close(): Promise<void> {
    this.#incoming.end();
  }
}
