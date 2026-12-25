import {
  canonicalBytes,
  commandKey,
  createDice,
  ManualClock,
  MemoryStorage,
  SeededRandom,
  signingKeyFromSeed,
  toBase64Url,
  utf8Decode,
  type Clock,
  type Fact,
  type Command,
  type Connection,
  type Json,
  type Random,
  type Storage,
} from '@twentide/core';
import { Table, type Processor, type Renderer, type Submitted, type TableOptions } from '../src/index.ts';

export const tableKey = signingKeyFromSeed(new Uint8Array(32).fill(2));
export const GENESIS_HASH = toBase64Url(new Uint8Array(32).fill(9));

/** A command nonce with `n` in its last four bytes. */
export function nonceOf(n: number): string {
  const bytes = new Uint8Array(16);
  new DataView(bytes.buffer).setUint32(12, n);
  return toBase64Url(bytes);
}

export const command = (n: number, args: Record<string, unknown> = {}, dev = 'device-a'): Command => ({
  v: 1,
  id: { dev, nonce: nonceOf(n) },
  campaign: 'cmp_1',
  type: 'test',
  args,
  base: { epoch: 'E0', seq: 1 },
  at: '2026-12-16T20:00:00Z',
  sig: 'sig',
});

/** Test processor: adds to a counter and rolls a die; a logged command is a duplicate. */
export const processor: Processor = ({ command: cmd, dice, history }) => {
  const logged = history(commandKey(cmd)).at(-1);
  if (logged) return { kind: 'duplicate', fact: logged };
  return {
    kind: 'record',
    resolution: {
      status: 'accepted',
      effects: [{ op: 'add', path: ['world', 'count'], by: Number(cmd.args['by'] ?? 1) }],
      rolls: [{ expr: '1d20', results: [dice.roll(20)], source: 'table' }],
    },
  };
};

/** The fact a submitted command was recorded as. */
export function recorded(submitted: Submitted): Fact {
  if (submitted.kind !== 'recorded') throw new Error(`the command was not recorded: ${submitted.kind}`);
  return submitted.fact;
}

export const render: Renderer = {
  full: (state, at) => canonicalBytes({ full: { count: state.world['count'] ?? 0, at: at ? { ...at } : null } }),
  update: (state, fact) => canonicalBytes({ seq: fact.seq, count: state.world['count'] ?? 0 }),
};

export const decode = (bytes: Uint8Array | null): Json => (bytes ? (JSON.parse(utf8Decode(bytes)) as Json) : null);

export interface Ports {
  readonly storage: Storage;
  readonly clock: Clock;
  readonly random: Random;
}

export const memoryPorts = (): Ports & { clock: ManualClock; storage: MemoryStorage } => ({
  storage: new MemoryStorage(),
  clock: new ManualClock(1000),
  random: new SeededRandom(1),
});

export const options = (ports: Ports, extra: Partial<TableOptions> = {}): TableOptions => ({
  ports,
  campaign: 'cmp_1',
  genesisHash: GENESIS_HASH,
  key: tableKey,
  code: 'test',
  engine: 'test-engine',
  packs: {},
  processor,
  render,
  ...extra,
});

export const openTable = (ports: Ports, extra: Partial<TableOptions> = {}): Promise<Table> => Table.open(options(ports, extra));

/** A connection whose sends never finish, as on a link that stopped answering. */
export function stuckConnection(): Connection & { closed: boolean } {
  return {
    closed: false,
    send: () => new Promise<void>(() => {}),
    receive: () => new Promise<Uint8Array | null>(() => {}),
    close() {
      this.closed = true;
      return Promise.resolve();
    },
  };
}

/** Lets every queued promise callback run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

/** The same ports, each call answering after a different number of turns of the event loop. */
export function delayed(ports: Ports, seed: number): Ports {
  const dice = createDice(new Uint8Array(32).fill(seed));
  const wait = async () => {
    for (let i = dice.roll(20); i > 0; i--) await Promise.resolve();
  };
  const slow = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(object, property) {
        const value = Reflect.get(object, property) as unknown;
        if (typeof value !== 'function') return value;
        if (property === 'facts') {
          return async function* (...args: unknown[]) {
            for await (const fact of (value as (...a: unknown[]) => AsyncIterable<unknown>).apply(object, args)) {
              await wait();
              yield fact;
            }
          };
        }
        return async (...args: unknown[]) => {
          await wait();
          const result = (await (value as (...a: unknown[]) => unknown).apply(object, args)) as unknown;
          await wait();
          return result;
        };
      },
    });
  return { storage: slow(ports.storage), clock: ports.clock, random: slow(ports.random) };
}
