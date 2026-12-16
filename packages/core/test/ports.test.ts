// The ports, and their in-memory versions.
import { describe, expect, it } from 'vitest';
import { describeStorage } from './storage-contract.ts';
import {
  createDice,
  ManualClock,
  MemoryStorage,
  MemoryTransport,
  newEpochId,
  SeededRandom,
} from '../src/index.ts';

describeStorage('memory storage', async () => new MemoryStorage());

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
