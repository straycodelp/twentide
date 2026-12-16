// A WebSocket as a Connection: binary messages only, one Noise message each.
import { WebSocket, type RawData } from 'ws';
import type { Connection } from '@twentide/core';

/** Messages read ahead before the socket stops reading from the network. */
const READ_AHEAD = 64;

const bytesOf = (data: RawData): Uint8Array =>
  Array.isArray(data) ? new Uint8Array(Buffer.concat(data)) : new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));

export function socketConnection(socket: WebSocket): Connection {
  const inbox: Uint8Array[] = [];
  const readers: ((message: Uint8Array | null) => void)[] = [];
  let ended = false;

  const end = (): void => {
    if (ended) return;
    ended = true;
    inbox.length = 0;
    for (const reader of readers.splice(0)) reader(null);
  };

  socket.on('message', (data, isBinary) => {
    if (ended) return;
    if (!isBinary) {
      socket.close(1003, 'binary only');
      end();
      return;
    }
    const message = bytesOf(data);
    const reader = readers.shift();
    if (reader) reader(message);
    else {
      inbox.push(message);
      if (inbox.length >= READ_AHEAD) socket.pause();
    }
  });
  socket.on('close', end);
  socket.on('error', end);

  return {
    send: (message) =>
      new Promise((done, fail) => {
        if (ended || socket.readyState !== WebSocket.OPEN) {
          fail(new Error('the connection is closed'));
          return;
        }
        socket.send(message, { binary: true }, (error) => (error ? fail(error) : done()));
      }),
    receive: () => {
      const message = inbox.shift();
      if (message) {
        if (inbox.length < READ_AHEAD / 2) socket.resume();
        return Promise.resolve(message);
      }
      if (ended) return Promise.resolve(null);
      return new Promise((done) => readers.push(done));
    },
    close: async () => {
      end();
      socket.close();
    },
  };
}
