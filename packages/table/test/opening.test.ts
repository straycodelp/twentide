// What a table reads of a long log to open: a device that fills it must not keep it from opening again.
import { expect, it } from 'vitest';
import { MemoryStorage, signCommand, type Command, type Storage } from '@twentide/core';
import { nonceOf } from './support.ts';
import { admit, ALICE, alice, campaign, playerView, presented, pub, Room, until } from './room.ts';

const MB = 1024 * 1024;

/** The same storage, counting how long as JSON the facts it gives are. */
function measured(storage: MemoryStorage): { readonly storage: MemoryStorage, readonly length: () => number } {
  let length = 0;
  const count = <T>(value: T): T => {
    if (value !== null && value !== undefined) length += JSON.stringify(value).length;
    return value;
  };
  async function* each(facts: AsyncIterable<unknown>): AsyncGenerator<unknown> {
    for await (const fact of facts) yield count(fact);
  }
  const reads = new Set<keyof Storage>(['facts', 'recentFacts', 'lastFact']);
  const proxy = new Proxy(storage, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      const call = (...args: unknown[]): unknown => (value as (...a: unknown[]) => unknown).apply(target, args);
      if (!(reads as ReadonlySet<unknown>).has(name)) return call;
      return (...args: unknown[]) => {
        const given = call(...args);
        return given instanceof Promise ? given.then(count) : each(given as AsyncIterable<unknown>);
      };
    },
  });
  return { storage: proxy, length: () => length };
}

it('opens without reading the whole of a log that a player filled with long refused commands', async () => {
  const storage = new MemoryStorage();
  const { room, dm } = await campaign({}, undefined, storage);
  await admit(room, dm, alice, ALICE);
  const long = 'x'.repeat(300_000);
  const at = room.table.at;
  if (!at) throw new Error('nothing is recorded');
  const { campaign: { id } } = room.table.state as unknown as { campaign: { id: string } };
  for (let n = 1; n <= 60; n++) {
    const command: Command = signCommand({ v: 1, id: { dev: pub(alice), nonce: nonceOf(n) }, campaign: id, type: 'importCharacter', args: { long }, base: at, at: '2026-12-16T20:00:00Z' }, alice.secretKey);
    expect(await room.table.submit(command)).toMatchObject({ kind: 'recorded', fact: { status: 'rejected' } });
    await room.clock.advance(1000);
  }
  await room.close();

  const { storage: counted, length } = measured(storage);
  const again = await Room.open(presented, {}, counted);
  expect(length()).toBeLessThan(10 * MB);
  // It is the same campaign, and its history goes back to the first command.
  const phone = again.client(alice);
  await again.join(phone);
  await until(() => phone.view !== null, 'the view');
  expect(playerView(phone).campaign.name).toBe('The Keep');
  await again.close();
});
