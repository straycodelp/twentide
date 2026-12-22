import type { Clock, Connection, Random } from '@twentide/core';
import { tableUrl } from './page.ts';

export const browserClock: Clock = {
  now: async () => Date.now(),
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
};

export const browserRandom: Random = {
  bytes: async (length) => crypto.getRandomValues(new Uint8Array(length)),
};

const OPEN_TIMEOUT_MS = 8000;

/** A WebSocket to the table this page came from, as a Connection. */
export async function connectTable(url = tableUrl(location.href)): Promise<Connection> {
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  const inbox: Uint8Array[] = [];
  const readers: ((message: Uint8Array | null) => void)[] = [];
  let ended = false;
  const end = (): void => {
    ended = true;
    for (const reader of readers.splice(0)) reader(null);
  };
  socket.addEventListener('message', (event: MessageEvent<ArrayBuffer>) => {
    const message = new Uint8Array(event.data);
    const reader = readers.shift();
    if (reader) reader(message);
    else inbox.push(message);
  });
  socket.addEventListener('close', end);
  await new Promise<void>((done, fail) => {
    const timeout = setTimeout(() => {
      socket.close();
      fail(new Error('the table did not answer'));
    }, OPEN_TIMEOUT_MS);
    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      done();
    });
    socket.addEventListener('error', () => {
      clearTimeout(timeout);
      fail(new Error('the table is not reachable'));
    });
  });
  return {
    send: async (message) => {
      if (ended || socket.readyState !== WebSocket.OPEN) throw new Error('the connection is closed');
      socket.send(new Uint8Array(message));
    },
    receive: () => {
      const message = inbox.shift();
      if (message) return Promise.resolve(message);
      if (ended) return Promise.resolve(null);
      return new Promise((done) => readers.push(done));
    },
    close: async () => {
      end();
      socket.close();
    },
  };
}
