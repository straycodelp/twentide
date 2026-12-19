// What a device on the network can ask for before it is anybody.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHttpServer } from '../src/http.ts';

const appDir = mkdtempSync(join(tmpdir(), 'twentide-http-'));
const server = createHttpServer({ appDir, onConnection: () => {} });
const port = (): number => (server.address() as AddressInfo).port;

/** Sends a request as it is written: `fetch` would correct its address. */
const raw = (request: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let answer = '';
    const socket = connect(port(), '127.0.0.1', () => socket.write(request));
    socket.on('data', (data) => (answer += data.toString()));
    socket.on('close', () => resolve(answer));
    socket.on('error', reject);
  });

beforeAll(async () => {
  mkdirSync(join(appDir, 'assets'));
  writeFileSync(join(appDir, 'index.html'), 'page');
  writeFileSync(join(appDir, 'licenses.md'), 'licences');
  writeFileSync(join(appDir, 'assets', 'app-1a2b.js'), 'script');
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(appDir, { recursive: true, force: true });
});

describe('the server of the local network', () => {
  it('refuses an address that cannot be read, and goes on', async () => {
    const upgrade = 'Host: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n';
    expect(await raw(`GET // HTTP/1.1\r\n${upgrade}`)).toMatch(/^HTTP\/1\.1 400 /);
    expect(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).toMatch(/^HTTP\/1\.1 400 /);
    expect((await fetch(`http://127.0.0.1:${port()}/`)).status).toBe(200);
  });

  it('serves the licences as text, and keeps for long only the files named by their content', async () => {
    const licences = await fetch(`http://127.0.0.1:${port()}/licenses.md`);
    expect([licences.headers.get('content-type'), licences.headers.get('cache-control')]).toEqual(['text/plain; charset=utf-8', 'no-cache']);
    expect((await fetch(`http://127.0.0.1:${port()}/assets/app-1a2b.js`)).headers.get('cache-control')).toContain('immutable');
  });
});
