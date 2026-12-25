// The table's skeleton: one serial queue, a send queue per connection, durable before visible.
import {
  commandKey,
  emptyState,
  epochStartOf,
  hashFact,
  logStart,
  ManualClock,
  MemoryStorage,
  MemoryTransport,
  replay,
  signingKeyFromSeed,
  signObject,
  STATE_SCHEMA_VERSION,
  stateHash,
  toBase64Url,
  verifySigned,
  verifyEpoch,
  type Connection,
  type Fact,
  type Lease,
  type Snapshot,
  type Storage,
} from '@twentide/core';
import { describe, expect, it } from 'vitest';
import type { Processor } from '../src/index.ts';
import {
  command,
  decode,
  delayed,
  GENESIS_HASH,
  memoryPorts,
  openTable,
  processor,
  recorded,
  settle,
  nonceOf,
  stuckConnection,
  tableKey,
  type Ports,
} from './support.ts';
import { factsOf } from '../../core/test/facts.ts';

const connect = async (transport: MemoryTransport): Promise<[Connection, Connection]> => {
  const client = await transport.connect();
  return [client, (await transport.accept()) as Connection];
};

/** Its first command drops a key that does not exist. */
const bad: Processor = (input) =>
  input.command.id.nonce === nonceOf(1)
    ? { kind: 'record', resolution: { status: 'accepted', effects: [{ op: 'drop', path: ['world', 'x'], prev: 1 }] } }
    : processor(input);

describe('opening, submitting, closing', () => {
  it('writes a signed, chained epoch from start to end', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports);
    await table.submit(command(1, { by: 2 }));
    await table.submit(command(2, { by: 3 }));
    await table.close();
    const log = await factsOf(ports.storage);
    expect(log.map((f) => f.system?.type ?? f.command?.id.nonce)).toEqual(['epochStart', nonceOf(1), nonceOf(2), 'epochEnd']);
    // The test commands are unsigned, so verification stops at the first one.
    expect(verifyEpoch(log, { prev: GENESIS_HASH })).toMatchObject({ ok: false, at: 1, reason: 'command' });
    expect(log.at(-1)?.system?.['state']).toBe(stateHash(table.state));
    expect(table.state.world).toEqual({ count: 5 });
    await expect(table.submit(command(3))).rejects.toMatchObject({ code: 'closed' });
  });

  it('an accepted closeTable command ends the epoch after its own fact', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports);
    await table.submit({ ...command(1), type: 'closeTable' });
    const log = await factsOf(ports.storage);
    expect(log.map((f) => f.system?.type ?? f.command?.type)).toEqual(['epochStart', 'closeTable', 'epochEnd']);
    await expect(table.submit(command(2))).rejects.toMatchObject({ code: 'closed' });
  });

  it('gives each command a die from a seed drawn from the random port', async () => {
    const table = await openTable(memoryPorts());
    const first = recorded(await table.submit(command(1)));
    const again = recorded(await openTable(memoryPorts()).then((t) => t.submit(command(1))));
    expect(first.rolls).toEqual(again.rolls);
  });

  it('a resolution that cannot be applied stores nothing and the table goes on', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports, { processor: bad });
    await expect(table.submit(command(1))).rejects.toThrow();
    await table.submit(command(2));
    expect((await factsOf(ports.storage)).length).toBe(2);
    expect(table.stopped).toBe(false);
  });
});

describe('outcomes', () => {
  it('a command already logged is answered with its fact and nothing is written', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports);
    const first = recorded(await table.submit(command(1)));
    expect(await table.submit(command(1))).toEqual({ kind: 'duplicate', fact: first });
    expect((await factsOf(ports.storage)).length).toBe(2);
  });

  it('a dropped command is not logged', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports, { processor: () => ({ kind: 'drop', code: 'revoked' }) });
    expect(await table.submit(command(1))).toEqual({ kind: 'drop', code: 'revoked' });
    expect((await factsOf(ports.storage)).length).toBe(1);
  });

  it('reads ahead the history of a decision and of the command it names, and nothing else', async () => {
    const seen: number[][] = [];
    const table = await openTable(memoryPorts(), {
      processor: (input) => {
        if (input.command.type === 'undo') {
          seen.push([input.history(`device-a/${nonceOf(2)}`).length, input.history(`device-a/${nonceOf(1)}`).length]);
          expect(() => input.history(`device-z/${nonceOf(9)}`)).toThrow(/read ahead/);
        }
        return processor(input);
      },
    });
    await table.submit(command(1));
    await table.submit({ ...command(2), type: 'undo', args: { command: `device-a/${nonceOf(1)}` } });
    expect(seen).toEqual([[0, 1]]);
  });

  it('a device past 30 commands in a second is dropped with rateLimited; duplicates do not count', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports);
    for (let n = 1; n <= 30; n++) recorded(await table.submit(command(n)));
    expect(await table.submit(command(1))).toMatchObject({ kind: 'duplicate' });
    expect(await table.submit(command(31))).toEqual({ kind: 'drop', code: 'rateLimited' });
    recorded(await table.submit(command(31, {}, 'device-b')));
    await ports.clock.advance(1000);
    recorded(await table.submit(command(31)));
  });
});

describe('recovery', () => {
  it('a table killed between two facts resumes its epoch with nothing lost', async () => {
    const ports = memoryPorts();
    const before = await openTable(ports);
    await before.submit(command(1));
    const after = await openTable(ports);
    expect(after.state).toEqual(before.state);
    const fact = recorded(await after.submit(command(2)));
    expect(fact).toMatchObject({ seq: 3, epoch: (await factsOf(ports.storage))[0]?.epoch });
  });

  it('after a closed epoch it starts a new one whose parent is the last fact', async () => {
    const ports = memoryPorts();
    const first = await openTable(ports);
    await first.close();
    await openTable(ports);
    const log = await factsOf(ports.storage);
    const start = log.at(-1) as Fact;
    expect(start).toMatchObject({ seq: 1, system: { type: 'epochStart', parent: { epoch: log[0]?.epoch, seq: 2 } } });
    expect(start.epoch).not.toBe(log[0]?.epoch);
  });

  it('a different table key does not continue an epoch it did not sign', async () => {
    const ports = memoryPorts();
    await openTable(ports);
    await openTable(ports, { key: signingKeyFromSeed(new Uint8Array(32).fill(4)) });
    const log = await factsOf(ports.storage);
    expect(log.map((f) => [f.seq, f.system?.type])).toEqual([
      [1, 'epochStart'],
      [1, 'epochStart'],
    ]);
  });

  it('rebuilds from the log when the snapshot was made by other code', async () => {
    const ports = memoryPorts();
    const first = await openTable(ports, { code: 'old' });
    await first.submit(command(1, { by: 4 }));
    const snapshot = await ports.storage.readSnapshot();
    expect(snapshot?.code).toBe('old');
    const second = await openTable(ports, { code: 'new' });
    expect(second.state.world).toEqual({ count: 4 });
  });
});

describe('a log of an older format', () => {
  const old = (seq: number, effects: Fact['effects']): Fact => ({
    epoch: 'E0', seq, prev: 'p', sv: 1, time: seq, kind: 'system', system: { type: seq === 1 ? 'epochStart' : 'clamp' }, status: 'accepted', effects, sig: 's',
  });
  const born = old(2, [{ op: 'put', path: ['characters', 'chr_a'], value: { name: 'Ada', spells: { known: {}, prepared: {} } }, prev: null }]);

  it('opens converted, goes on in today’s format, and opens again the same', async () => {
    const ports = memoryPorts();
    await ports.storage.append(old(1, []));
    await ports.storage.append(born);
    const first = await openTable(ports, {});
    expect(first.state.characters['chr_a']).toMatchObject({ name: 'Ada', spells: {}, effects: {} });
    expect(recorded(await first.submit(command(1, { by: 4 }))).sv).toBe(STATE_SCHEMA_VERSION);
    for (const code of ['test', 'other']) {
      const again = await openTable(ports, { code });
      expect(again.state).toEqual(first.state);
    }
  });

  it('starts from a snapshot of any program, converted, and reads only what follows it', async () => {
    const ports = memoryPorts();
    await ports.storage.append(old(1, []));
    const { state } = replay(logStart('cmp_1'), [old(1, []), born]);
    await ports.storage.append(born, { at: { epoch: 'E0', seq: 2 }, state, hash: 'h', code: 'an older program', sv: 1 });
    const read: unknown[] = [];
    const facts = ports.storage.facts.bind(ports.storage);
    ports.storage.facts = (after) => {
      read.push(after);
      return facts(after) as AsyncGenerator<Fact>;
    };
    const table = await openTable(ports);
    expect(table.state.characters['chr_a']).toMatchObject({ name: 'Ada', spells: {}, effects: {} });
    expect(read).toEqual([{ epoch: 'E0', seq: 2 }]);
  });

  it('gives the pipeline what an undo inverts in today’s format, whoever undoes it', async () => {
    const ports = memoryPorts();
    const creation = command(1);
    const seen: Fact[] = [];
    const undoing: Processor = (input) => {
      if (input.command.type === 'undo') seen.push(...input.history(commandKey(creation)));
      return processor(input);
    };
    await ports.storage.append(old(1, []));
    const { system: _system, ...plain } = born;
    await ports.storage.append({ ...plain, kind: 'command', command: creation });
    const table = await openTable(ports, { processor: undoing });
    const undo = (n: number) => ({ ...command(n, { command: commandKey(creation) }), type: 'undo' });
    await table.submit(undo(2));
    await table.submit(undo(3));
    expect(seen).toHaveLength(2);
    for (const fact of seen) {
      expect(fact.sv).toBe(STATE_SCHEMA_VERSION);
      expect(fact.effects).toMatchObject([{ op: 'put', path: ['characters', 'chr_a'], value: table.state.characters['chr_a'], prev: null }]);
    }
  });

  it('does not trust a snapshot that names no format, even from a program of the same version', async () => {
    const ports = memoryPorts();
    await ports.storage.append(old(1, []));
    const code = 'same';
    const stale = { at: { epoch: 'E0', seq: 2 }, state: emptyState('cmp_1'), hash: 'h', code };
    await ports.storage.append(born, stale as unknown as Snapshot);
    const table = await openTable(ports, { code });
    expect(Object.keys(table.state.characters)).toEqual(['chr_a']);
  });
});

describe('connections', () => {
  it('sends a full view on attaching, then each fact', async () => {
    const table = await openTable(memoryPorts());
    await table.submit(command(1));
    const transport = new MemoryTransport();
    const [client, server] = await connect(transport);
    await table.attach(server);
    await table.submit(command(2));
    expect(decode(await client.receive())).toMatchObject({ full: { count: 1 } });
    expect(decode(await client.receive())).toEqual({ seq: 3, count: 2 });
  });

  it('a connection that never answers stalls no other and is closed when it overflows, then resyncs', async () => {
    const table = await openTable(memoryPorts(), { sendLimit: 3 });
    const stuck = stuckConnection();
    const transport = new MemoryTransport();
    const [client, server] = await connect(transport);
    await table.attach(stuck);
    await table.attach(server);
    for (let n = 1; n <= 10; n++) await table.submit(command(n));
    expect(stuck.closed).toBe(true);
    const received = [];
    for (let i = 0; i < 11; i++) received.push(decode(await client.receive()));
    expect(received.at(-1)).toEqual({ seq: 11, count: 10 });
    const [again, newServer] = await connect(transport);
    await table.attach(newServer);
    expect(decode(await again.receive())).toMatchObject({ full: { count: 10 } });
  });

  it('closing the table closes the connections after their last message', async () => {
    const table = await openTable(memoryPorts());
    const transport = new MemoryTransport();
    const [client, server] = await connect(transport);
    await table.attach(server);
    await table.close();
    await client.receive();
    expect(decode(await client.receive())).toMatchObject({ seq: 2 });
    expect(await client.receive()).toBeNull();
  });
});

const failing = (storage: MemoryStorage, append: Storage['append']): Storage =>
  new Proxy(storage, {
    get: (target, property) =>
      property === 'append' ? append : (Reflect.get(target, property) as (...a: unknown[]) => unknown).bind(target),
  });

describe('storage that fails', () => {
  it.each([
    ['hangs', (): Storage['append'] => () => new Promise<void>(() => {})],
    ['fails', (): Storage['append'] => () => Promise.reject(new Error('disk full'))],
  ])('a write that %s stops the table, which restarts from its log', async (_name, broken) => {
    const ports = memoryPorts();
    const clock = ports.clock as ManualClock;
    const healthy = await openTable(ports);
    await healthy.submit(command(1));

    let append: Storage['append'] = (f, s) => ports.storage.append(f, s);
    const table = await openTable({ ...ports, storage: failing(ports.storage, (f, s) => append(f, s)) });
    const transport = new MemoryTransport();
    const [client, server] = await connect(transport);
    await table.attach(server);
    await client.receive();
    append = broken();

    const result = table.submit(command(2));
    const queued = table.submit(command(3));
    const outcome = expect(result).rejects.toMatchObject({ code: 'storage' });
    const later = expect(queued).rejects.toMatchObject({ code: 'stopped' });
    await settle();
    await clock.advance(10_000);
    await outcome;
    await later;

    expect(table.stopped).toBe(true);
    expect(await client.receive()).toBeNull();
    const restarted = await openTable(ports);
    expect(restarted.state.world).toEqual({ count: 1 });
  });

  it('nothing is visible before the fact is stored', async () => {
    const ports = memoryPorts();
    const held: (() => void)[] = [];
    const gate: Storage['append'] = (f, s) => new Promise<void>((done) => held.push(() => done(ports.storage.append(f, s))));
    let append: Storage['append'] = (f, s) => ports.storage.append(f, s);
    const table = await openTable({ ...ports, storage: failing(ports.storage, (f, s) => append(f, s)) });
    const transport = new MemoryTransport();
    const [client, server] = await connect(transport);
    await table.attach(server);
    await client.receive();
    append = gate;
    const submitted = table.submit(command(1));
    let seen = false;
    const next = client.receive().then(() => (seen = true));
    await settle();
    expect(seen).toBe(false);
    expect(table.state.world).toEqual({});
    held[0]?.();
    await submitted;
    await next;
    expect(seen).toBe(true);
  });
});

const session = async (ports: Ports): Promise<{ log: readonly Fact[]; hash: string }> => {
  const table = await openTable(ports);
  const transport = new MemoryTransport();
  const [client, server] = await connect(transport);
  await table.attach(server);
  await Promise.all(Array.from({ length: 30 }, (_, i) => table.submit(command(i + 1, { by: i }, `device-${i % 3}`))));
  await table.close();
  while (await client.receive());
  return { log: await factsOf(ports.storage), hash: stateHash(table.state) };
};

describe('determinism', () => {
  it('gives the same log and state hash when the ports answer after random delays', async () => {
    const plain = await session(memoryPorts());
    for (const seed of [1, 2, 3]) {
      expect(await session(delayed(memoryPorts(), seed))).toEqual(plain);
    }
  });
});

describe('epochs and leases', () => {
  it('epochStart carries a lease the table signed for its own epoch, the engine, the packs and the protocol', async () => {
    const ports = memoryPorts();
    const table = await openTable(ports);
    const [first] = await factsOf(ports.storage);
    const start = epochStartOf(first as Fact);
    expect(start).toMatchObject({ parent: null, table: toBase64Url(tableKey.publicKey), engine: 'test-engine', packs: {}, protocol: [1, 1] });
    expect(verifySigned(start?.lease as Lease)).toBe(true);
    expect(start?.lease.body).toMatchObject({ kind: 'lease', campaign: 'cmp_1', epoch: first?.epoch, parent: null, forced: false });
    expect(table.lease).toEqual(start?.lease);
  });

  it('the next epoch names the last fact of the previous one as its parent', async () => {
    const ports = memoryPorts();
    const before = await openTable(ports);
    await before.submit(command(1));
    await before.close();
    const end = (await ports.storage.lastFact()) as Fact;
    const after = await openTable(ports);
    expect(after.lease.body.parent).toEqual({ epoch: end.epoch, seq: end.seq, hash: hashFact(end) });
    expect(after.lease.body.epoch).not.toBe(end.epoch);
  });

  it('a table that resumes its epoch shows the same lease', async () => {
    const ports = memoryPorts();
    const before = await openTable(ports);
    await before.submit(command(1));
    expect((await openTable(ports)).lease).toEqual(before.lease);
  });

  it('starts the next epoch from a given lease, and refuses one whose parent is not its last fact', async () => {
    const ports = memoryPorts();
    await openTable(ports).then((t) => t.close());
    const end = (await ports.storage.lastFact()) as Fact;
    const authority = signingKeyFromSeed(new Uint8Array(32).fill(7));
    const body = { kind: 'lease' as const, campaign: 'cmp_1', epoch: 'ep_restore', table: toBase64Url(tableKey.publicKey), forced: false };
    const wrong = signObject({ ...body, parent: null }, authority);
    await expect(openTable(ports, { lease: wrong })).rejects.toMatchObject({ code: 'lease' });
    const lease = signObject({ ...body, parent: { epoch: end.epoch, seq: end.seq, hash: hashFact(end) } }, authority);
    expect((await openTable(ports, { lease })).lease.body.epoch).toBe('ep_restore');
  });
});

/** Storage that dies after `limit` appends: the process was killed between two facts. */
function dying(inner: MemoryStorage, limit: number): Storage {
  let appended = 0;
  return {
    append: (fact, snapshot) => (++appended > limit ? Promise.reject(new Error('killed')) : inner.append(fact, snapshot)),
    facts: (after) => inner.facts(after),
    recentFacts: (limit) => inner.recentFacts(limit),
    lastFact: () => inner.lastFact(),
    epochStart: (epoch) => inner.epochStart(epoch),
    commandFacts: (key) => inner.commandFacts(key),
    readSnapshot: () => inner.readSnapshot(),
    get: (key) => inner.get(key),
    put: (key, value) => inner.put(key, value),
    getPack: (hash) => inner.getPack(hash),
    putPack: (hash, bytes) => inner.putPack(hash, bytes),
  };
}

describe('killed between any two facts', () => {
  const commands = Array.from({ length: 12 }, (_, i) => command(i + 1, { by: i + 1 }, `device-${i % 3}`));
  const total = commands.reduce((sum, c) => sum + Number(c.args['by']), 0);

  it.each(Array.from({ length: commands.length + 1 }, (_, k) => k + 1))(
    'after %i facts: restarts from storage, clients resubmit, nothing is lost or applied twice',
    async (limit) => {
      const storage = new MemoryStorage();
      const ports = { ...memoryPorts(), storage };
      const doomed = await openTable({ ...ports, storage: dying(storage, limit) }).catch(() => null);
      for (const c of commands) {
        if (!doomed || doomed.stopped) break;
        await doomed.submit(c).catch(() => null);
      }
      const table = await openTable(ports);
      for (const c of commands) await table.submit(c);
      expect(table.state.world['count']).toBe(total);
      await table.close();
      const log = await factsOf(storage);
      const keys = log.filter((f) => f.kind === 'command').map((f) => `${f.command?.id.dev}/${f.command?.id.nonce}`);
      expect(new Set(keys).size).toBe(commands.length);
      expect(keys).toHaveLength(commands.length);
    },
  );
});
