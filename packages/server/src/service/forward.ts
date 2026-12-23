// A WebSocket passed on to the process of its campaign, byte for byte.
import { request as httpRequest, STATUS_CODES, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

/** How long a device may take to close its side once the campaign closed its own. */
const LINGER_MS = 5000;

/** Answers an upgrade that is not made. */
export function refuseUpgrade(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Tells the campaign which connection of its DM this is, as the service names it. */
export const CONNECTION_HEADER = 'x-twentide-connection';

/** Passes the upgrade `request` on to `path` at the local socket `to`. Resolves when the connection is over. */
export function forwardUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, to: string, path: string, connection: string): Promise<void> {
  // Where the page comes from was checked by the service, which knows its own address; the session is its own affair.
  const { origin: _origin, cookie: _cookie, ...headers } = request.headers;
  return new Promise((done) => {
    const upstream = httpRequest({ socketPath: to, path, method: 'GET', headers: { ...headers, [CONNECTION_HEADER]: connection }, agent: false });
    socket.once('close', () => {
      upstream.destroy();
      done();
    });
    upstream.on('error', () => refuseUpgrade(socket, 502));
    upstream.once('response', (response) => {
      response.resume();
      refuseUpgrade(socket, response.statusCode ?? 502);
    });
    upstream.once('upgrade', (response, inner, innerHead) => {
      const lines = [`HTTP/1.1 101 ${response.statusMessage}`];
      for (let i = 0; i < response.rawHeaders.length; i += 2) lines.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (innerHead.length > 0) socket.write(innerHead);
      if (head.length > 0) inner.write(head);
      // Ended, not destroyed: what the campaign said last, such as why it closes, still goes out.
      inner.on('error', () => socket.end());
      inner.once('close', () => {
        socket.end();
        setTimeout(() => socket.destroy(), LINGER_MS).unref();
      });
      socket.once('close', () => inner.destroy());
      inner.pipe(socket);
      socket.pipe(inner);
    });
    upstream.end();
  });
}
