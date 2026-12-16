// The ports, and their in-memory versions.
import { describe, expect, it } from 'vitest';
import {
  createDice,
  emptyState,
  ManualClock,
  MemoryStorage,
  MemoryTransport,
  newEpochId,
  SeededRandom,
  takeSnapshot,
  type Command,
  type Fact,
} from '../src/index.ts';

const withoutSystem = ({ system: _system, ...rest }: Fact): Fact => rest;

const fact = (seq: number, epoch = 'E1'): Fact => ({
  epoch,
  seq,
  prev: 'p',
  sv: 1,
  time: seq,
  kind: 'system',
  system: { type: 'clamp' },
  status: 'accepted',
  effects: [],
  sig: 's',
});

const cmd = (n: number): Command => ({ v: 1, id: { dev: 'd', n }, campaign: 'c', type: 't', args: {}, base: { epoch: 'E1', seq: 1 }, at: 'a', sig: 's' });

const recordedAs = (seq: number, n: number, resolves?: string): Fact => ({
  ...withoutSystem(fact(seq)),
  kind: 'command',
  command: cmd(n),
  ...(resolves ? { resolves } : {}),
});

describe('memory storage', () => {
  it('keeps facts in the order they were appended and reads after a point', async () => {
    const storage = new MemoryStorage();
    expect(await storage.lastFact()).toBeNull();
    for (const f of [fact(1), fact(2), fact(1, 'E2')]) await storage.append(f);
    expect(await storage.readFacts(null)).toEqual([fact(1), fact(2), fact(1, 'E2')]);
    expect(await storage.readFacts({ epoch: 'E1', seq: 2 })).toEqual([fact(1, 'E2')]);
    expect(await storage.lastFact()).toEqual(fact(1, 'E2'));
  });

  it('finds the facts of a command key: the one that recorded it and those that resolve it', async () => {
    const storage = new MemoryStorage();
    const facts = [recordedAs(1, 1), recordedAs(2, 2), recordedAs(3, 3, 'd/1'), recordedAs(4, 1, 'd/1')];
    for (const f of facts) await storage.append(f);
    const found = await storage.commandFacts('d/1');
    expect(found.map((f) => f.seq)).toEqual([1, 3, 4]);
    expect(await storage.commandFacts('d/9')).toEqual([]);
  });

  it('refuses a point it does not have and a second fact at the same point', async () => {
    const storage = new MemoryStorage();
    await storage.append(fact(1));
    await expect(storage.readFacts({ epoch: 'E1', seq: 9 })).rejects.toThrow();
    await expect(storage.append(fact(1))).rejects.toThrow();
  });

  it('keeps the latest snapshot written with a fact', async () => {
    const storage = new MemoryStorage();
    expect(await storage.readSnapshot()).toBeNull();
    const snapshot = takeSnapshot({ epoch: 'E1', seq: 1 }, emptyState('cmp_1'), 'v');
    await storage.append(fact(1), snapshot);
    await storage.append(fact(2));
    expect(await storage.readSnapshot()).toEqual(snapshot);
  });

  it('gives back copies, never the stored objects', async () => {
    const storage = new MemoryStorage();
    const original = fact(1);
    await storage.append(original);
    const read = await storage.lastFact();
    expect(read).not.toBe(original);
    expect(read).toEqual(original);
  });

  it('keeps values and pack files by name', async () => {
    const storage = new MemoryStorage();
    expect(await storage.get('k')).toBeNull();
    await storage.put('k', { a: [1] });
    expect(await storage.get('k')).toEqual({ a: [1] });
    expect(await storage.getPack('h')).toBeNull();
    await storage.putPack('h', new Uint8Array([1, 2]));
    expect(await storage.getPack('h')).toEqual(new Uint8Array([1, 2]));
  });
});

describe('memory transport', () => {
  it('delivers messages in order both ways, and null after closing', async () => {
    const transport = new MemoryTransport();
    const client = await transport.connect();
    const server = await transport.accept();
    await client.send(new Uint8Array([1]));
    await client.send(new Uint8Array([2]));
    await server!.send(new Uint8Array([3]));
    expect(await server!.receive()).toEqual(new Uint8Array([1]));
    expect(await server!.receive()).toEqual(new Uint8Array([2]));
    expect(await client.receive()).toEqual(new Uint8Array([3]));
    const waiting = client.receive();
    await server!.close();
    expect(await waiting).toBeNull();
    await expect(client.send(new Uint8Array([4]))).rejects.toThrow();
  });

  it('accept waits for a connection and returns null once closed', async () => {
    const transport = new MemoryTransport();
    const accepted = transport.accept();
    await transport.connect();
    expect(await accepted).not.toBeNull();
    const next = transport.accept();
    await transport.close();
    expect(await next).toBeNull();
    await expect(transport.connect()).rejects.toThrow();
  });
});

describe('clock and random', () => {
  it('a manual clock resolves a wait only when time passes it', async () => {
    const clock = new ManualClock(1000);
    let done = false;
    const waiting = clock.wait(50).then(() => (done = true));
    await clock.advance(49);
    expect(done).toBe(false);
    await clock.advance(1);
    await waiting;
    expect(done).toBe(true);
    expect(await clock.now()).toBe(1050);
  });

  it('seeded random gives the same bytes for the same seed', async () => {
    const a = new SeededRandom(7);
    const b = new SeededRandom(7);
    expect(await a.bytes(40)).toEqual(await b.bytes(40));
    expect(await a.bytes(40)).not.toEqual(await new SeededRandom(8).bytes(40));
  });
});

describe('dice from a seed', () => {
  const seed = new Uint8Array(32).fill(5);
  const rolls = (sides: number, count: number, from = seed) => {
    const dice = createDice(from);
    return Array.from({ length: count }, () => dice.roll(sides));
  };

  it('is the same sequence for the same seed and another for another', () => {
    expect(rolls(20, 30)).toEqual(rolls(20, 30));
    expect(rolls(20, 30)).not.toEqual(rolls(20, 30, new Uint8Array(32).fill(6)));
  });

  it('stays within the die and reaches every face', () => {
    const results = rolls(6, 600);
    expect(Math.min(...results)).toBe(1);
    expect(Math.max(...results)).toBe(6);
    expect(new Set(results).size).toBe(6);
  });

  it('refuses a die that is not a whole number of faces and a short seed', () => {
    expect(() => createDice(seed).roll(0)).toThrow();
    expect(() => createDice(seed).roll(2.5)).toThrow();
    expect(() => createDice(new Uint8Array(16))).toThrow();
  });
});

describe('epoch ids', () => {
  it('is ep_ and 16 bytes in base32', () => {
    expect(newEpochId(new Uint8Array(16))).toBe(`ep_${'a'.repeat(26)}`);
    expect(() => newEpochId(new Uint8Array(15))).toThrow();
  });
});
