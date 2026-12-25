// What every Storage must do: the in-memory one and each platform's.
import { describe, expect, it } from 'vitest';
import { emptyState, takeSnapshot, type Command, type Fact, type Storage } from '../src/index.ts';
import { nonceOf } from './nonce.ts';
import { factsOf } from './facts.ts';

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

const cmd = (n: number): Command => ({ v: 1, id: { dev: 'd', nonce: nonceOf(n) }, campaign: 'c', type: 't', args: {}, base: { epoch: 'E1', seq: 1 }, at: 'a', sig: 's' });

const recordedAs = (seq: number, n: number, resolves?: string): Fact => ({
  ...withoutSystem(fact(seq)),
  kind: 'command',
  command: cmd(n),
  ...(resolves ? { resolves } : {}),
});

export function describeStorage(name: string, make: () => Promise<Storage>): void {
  describe(name, () => {
    it('keeps facts in the order they were appended and reads after a point', async () => {
      const storage = await make();
      expect(await storage.lastFact()).toBeNull();
      for (const f of [fact(1), fact(2), fact(1, 'E2')]) await storage.append(f);
      expect(await factsOf(storage)).toEqual([fact(1), fact(2), fact(1, 'E2')]);
      expect(await factsOf(storage, { epoch: 'E1', seq: 2 })).toEqual([fact(1, 'E2')]);
      expect(await storage.lastFact()).toEqual(fact(1, 'E2'));
    });

    it('finds the facts of a command key: the one that recorded it and those that resolve it', async () => {
      const storage = await make();
      const facts = [recordedAs(1, 1), recordedAs(2, 2), recordedAs(3, 3, `d/${nonceOf(1)}`), recordedAs(4, 1, `d/${nonceOf(1)}`)];
      for (const f of facts) await storage.append(f);
      const found = await storage.commandFacts(`d/${nonceOf(1)}`);
      expect(found.map((f) => f.seq)).toEqual([1, 3, 4]);
      expect(await storage.commandFacts(`d/${nonceOf(9)}`)).toEqual([]);
    });

    it('refuses a point it does not have and a second fact at the same point', async () => {
      const storage = await make();
      await storage.append(fact(1));
      await expect(factsOf(storage, { epoch: 'E1', seq: 9 })).rejects.toThrow();
      await expect(storage.append(fact(1))).rejects.toThrow();
    });

    it('reads the last facts, as many as fit', async () => {
      const storage = await make();
      const length = JSON.stringify(fact(1)).length;
      expect(await storage.recentFacts({ count: 2, length })).toEqual([]);
      for (const f of [fact(1), fact(2), fact(3)]) await storage.append(f);
      expect(await storage.recentFacts({ count: 2, length: 9 * length })).toEqual([fact(2), fact(3)]);
      expect(await storage.recentFacts({ count: 9, length: 9 * length })).toEqual([fact(1), fact(2), fact(3)]);
      expect(await storage.recentFacts({ count: 9, length })).toEqual([fact(3)]);
      expect(await storage.recentFacts({ count: 9, length: length - 1 })).toEqual([]);
    });

    it('goes on reading while others write, and reaches what they wrote', async () => {
      const storage = await make();
      const long = (seq: number): Fact => ({ ...fact(seq), reasons: [{ code: 'x'.repeat(700_000) }] });
      for (const seq of [1, 2, 3]) await storage.append(long(seq));
      const read: number[] = [];
      for await (const { seq } of storage.facts(null)) {
        if (seq === 1) await storage.append(long(4));
        read.push(seq);
      }
      expect(read).toEqual([1, 2, 3, 4]);
    });

    it('finds the first fact of an epoch', async () => {
      const storage = await make();
      for (const f of [fact(1), fact(2), fact(1, 'E2')]) await storage.append(f);
      expect(await storage.epochStart('E2')).toEqual(fact(1, 'E2'));
      expect(await storage.epochStart('E9')).toBeNull();
    });

    it('changes nothing when an append fails', async () => {
      const storage = await make();
      await storage.append(fact(1));
      await expect(storage.append(fact(1), takeSnapshot({ epoch: 'E1', seq: 1 }, emptyState('cmp_1'), 'v'))).rejects.toThrow();
      expect(await storage.readSnapshot()).toBeNull();
      expect(await factsOf(storage)).toEqual([fact(1)]);
    });

    it('keeps the latest snapshot written with a fact', async () => {
      const storage = await make();
      expect(await storage.readSnapshot()).toBeNull();
      const snapshot = takeSnapshot({ epoch: 'E1', seq: 1 }, emptyState('cmp_1'), 'v');
      await storage.append(fact(1), snapshot);
      await storage.append(fact(2));
      expect(await storage.readSnapshot()).toEqual(snapshot);
    });

    it('gives back copies, never the stored objects', async () => {
      const storage = await make();
      const original = fact(1);
      await storage.append(original);
      const read = await storage.lastFact();
      expect(read).not.toBe(original);
      expect(read).toEqual(original);
    });

    it('keeps values and pack files by name', async () => {
      const storage = await make();
      expect(await storage.get('k')).toBeNull();
      await storage.put('k', { a: [1] });
      expect(await storage.get('k')).toEqual({ a: [1] });
      expect(await storage.getPack('h')).toBeNull();
      await storage.putPack('h', new Uint8Array([1, 2]));
      expect(await storage.getPack('h')).toEqual(new Uint8Array([1, 2]));
    });
  });
}
