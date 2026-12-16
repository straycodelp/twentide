import { MemoryTransport, type Connection } from '@twentide/core';
import { describe, expect, it } from 'vitest';
import { SendQueue } from '../src/index.ts';
import { settle, stuckConnection } from './support.ts';

const bytes = (n: number) => new Uint8Array([n]);

describe('send queue', () => {
  it('sends in order', async () => {
    const transport = new MemoryTransport();
    const client = await transport.connect();
    const queue = new SendQueue((await transport.accept()) as Connection, 10, () => {});
    queue.push(bytes(1));
    queue.push(bytes(2));
    expect(await client.receive()).toEqual(bytes(1));
    expect(await client.receive()).toEqual(bytes(2));
  });

  it('closes a connection that falls further behind than its limit', async () => {
    const connection = stuckConnection();
    let closed = 0;
    const queue = new SendQueue(connection, 3, () => closed++);
    for (let i = 0; i < 4; i++) queue.push(bytes(i));
    expect(connection.closed).toBe(false);
    queue.push(bytes(4));
    queue.push(bytes(5));
    expect(connection.closed).toBe(true);
    expect(closed).toBe(1);
  });

  it('closes a connection whose waiting messages pass the byte limit', () => {
    const connection = stuckConnection();
    let closed = 0;
    const queue = new SendQueue(connection, 100, () => closed++, 10);
    queue.push(new Uint8Array(50));
    queue.push(new Uint8Array(6));
    queue.push(new Uint8Array(4));
    expect(connection.closed).toBe(false);
    queue.push(new Uint8Array(1));
    expect(connection.closed).toBe(true);
    expect(closed).toBe(1);
  });

  it('closes a connection that fails to send', async () => {
    let closed = false;
    const queue = new SendQueue(
      { send: () => Promise.reject(new Error('gone')), receive: () => Promise.resolve(null), close: async () => {} },
      3,
      () => (closed = true),
    );
    queue.push(bytes(1));
    await settle();
    expect(closed).toBe(true);
  });

  it('finish closes after what was queued has gone out', async () => {
    const transport = new MemoryTransport();
    const client = await transport.connect();
    const queue = new SendQueue((await transport.accept()) as Connection, 10, () => {});
    queue.push(bytes(1));
    queue.finish();
    queue.push(bytes(2));
    expect(await client.receive()).toEqual(bytes(1));
    expect(await client.receive()).toBeNull();
  });
});
