// HTTP: the app's files and the table's WebSocket at /table.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, STATUS_CODES, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_CLIENT_MESSAGE, NOISE_MAX_MESSAGE, type Connection } from '@twentide/core';
import { socketConnection } from './websocket.ts';

/** How long one that is refused may take to close its side. */
const REFUSED_LINGER_MS = 1000;

export const TABLE_PATH = '/table';
/** Where a server takes the DM's screens. */
export const DM_PATH = '/dm';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export interface HttpOptions {
  /** The built app; null serves no page. */
  readonly appDir: string | null
  readonly onConnection: (connection: Connection, request: IncomingMessage) => void
  /** False refuses the players' devices; absent, they are taken. */
  readonly isOpen?: () => boolean
  /** Takes the DM's screens; absent, nobody can be the DM from here. Who may was checked before. */
  readonly onDm?: (socket: WebSocket, request: IncomingMessage) => void
  /** Answers every request that is not a WebSocket's, in place of the app. */
  readonly onRequest?: (request: IncomingMessage, response: ServerResponse) => void
}

/** The path a request asks for, or null when its address cannot be read: anyone on the network can send one. */
export function pathOf(request: IncomingMessage): string | null {
  try {
    return new URL(request.url ?? '/', 'http://table').pathname;
  } catch {
    return null;
  }
}

/** The file under `root` that `pathname` names, or null when it would leave `root`. */
export function fileUnder(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const base = resolve(root);
  const file = resolve(base, `.${sep}${normalize(decoded)}`);
  return file === base || file.startsWith(base + sep) ? file : null;
}

async function serveFile(appDir: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const pathname = pathOf(request);
  let file = pathname === null ? null : fileUnder(appDir, pathname);
  if (!file) {
    response.writeHead(400, SECURITY_HEADERS).end();
    return;
  }
  const info = await stat(file).catch(() => null);
  // Paths without a file are the app's own routes.
  if (!info?.isFile()) file = join(appDir, 'index.html');
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  // The build names the files in assets/ after their content.
  const cache = file.startsWith(join(resolve(appDir), 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'no-cache';
  const stream = createReadStream(file);
  stream.once('error', () => response.headersSent ? response.destroy() : response.writeHead(404, SECURITY_HEADERS).end());
  stream.once('open', () => {
    response.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': cache });
    stream.pipe(response);
  });
}

/** A browser's WebSocket must come from a page of this address; apps send no Origin. */
export function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

/** Answers an upgrade that is not made. A client that keeps its side open does not keep the connection. */
export function refuseUpgrade(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  // Not at once: what it was still sending would take the answer away.
  setTimeout(() => socket.destroy(), REFUSED_LINGER_MS).unref();
}

/** Answers with the files of the app; null serves none. */
export const pageHandler = (appDir: string | null) => (request: IncomingMessage, response: ServerResponse): void => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, SECURITY_HEADERS).end();
    return;
  }
  if (!appDir) {
    response.writeHead(404, SECURITY_HEADERS).end();
    return;
  }
  serveFile(appDir, request, response).catch(() => response.destroy());
};

export function createHttpServer(options: HttpOptions): Server {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: NOISE_MAX_MESSAGE, perMessageDeflate: false });
  const { onDm, isOpen = () => true } = options;
  // Text that repeats itself, unlike what Noise encrypts.
  const dmSockets = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE, perMessageDeflate: { threshold: 1024 } });
  const server = createServer(options.onRequest ?? pageHandler(options.appDir));
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = pathOf(request);
    if (pathname === null) {
      refuseUpgrade(socket, 400);
      return;
    }
    if (onDm && pathname === DM_PATH) {
      dmSockets.handleUpgrade(request, socket, head, onDm);
      return;
    }
    if (pathname !== TABLE_PATH || !sameOrigin(request)) {
      refuseUpgrade(socket, 403);
      return;
    }
    if (!isOpen()) {
      refuseUpgrade(socket, 503);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => options.onConnection(socketConnection(ws), request));
  });
  server.on('close', () => {
    sockets.close();
    dmSockets.close();
  });
  // An upgraded connection is no longer the server's: closing all must end the WebSockets too, or a silent peer
  // keeps the server from closing.
  const closePlain = server.closeAllConnections.bind(server);
  server.closeAllConnections = () => {
    for (const socket of [...sockets.clients, ...dmSockets.clients]) socket.terminate();
    closePlain();
  };
  return server;
}
