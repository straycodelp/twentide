// Which campaigns of an account hold its places, on the real service: strangers and silent connections do not.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { fromBase64Url, newClientState, signingKeyFromSeed, TableClient, toBase64Url, utf8Decode } from '@twentide/core';
import { socketConnection, systemClock, systemRandom, type JoinPayload } from '../../server/src/index.ts';
import { newOperation, online, settled, TestService, type Dm } from './service-dm.ts';

let service: TestService;
beforeAll(async () => {
  service = await TestService.start({ openPerAccount: 1, joinMs: 0 });
}, 60_000);
afterAll(() => service.stop());

const table = (slug: string): WebSocket => {
  const socket = new WebSocket(`ws://127.0.0.1:${service.port}/c/${slug}/table`);
  socket.on('error', () => {});
  return socket;
};
const opened = (socket: WebSocket): Promise<boolean> =>
  new Promise((done) => {
    socket.once('open', () => done(true));
    socket.once('close', () => done(false));
  });

it('gives the place of a campaign to its DM over silent connections, and keeps it for an admitted player from strangers', async () => {
  const cookie = await service.signIn('sam@example.com');
  const make = async (name: string): Promise<Dm> => {
    const { slug } = (await (await service.post('campaigns', { operation: newOperation(), name, dmName: 'Sam' }, cookie)).json()) as { slug: string };
    return { cookie, slug };
  };
  const [first, second] = [await make('First'), await make('Second')];

  // Two connections that say nothing hold no place.
  const silent = [table(first.slug), table(first.slug)];
  expect(await Promise.all(silent.map(opened))).toEqual([true, true]);
  const { bridge } = service.screens(second);
  await online(bridge);
  await vi.waitFor(() => expect(silent.map((s) => s.readyState)).toEqual([WebSocket.CLOSED, WebSocket.CLOSED]));
  // The DM is there: nobody takes the place.
  expect(await opened(table(first.slug))).toBe(false);

  const person = toBase64Url(new Uint8Array(randomBytes(32)));
  expect(await settled(bridge, 'addMember', { person, name: 'Alice' })).toBe('accepted');
  const [url = ''] = (await bridge.snapshot()).joinUrls;
  const invitation = JSON.parse(utf8Decode(fromBase64Url(new URL(url).hash.slice('#j='.length)))) as JoinPayload;
  const key = signingKeyFromSeed(new Uint8Array(randomBytes(32)));
  const phone = new TableClient(newClientState(invitation.campaign.id, invitation.table), { key, random: systemRandom, clock: systemClock, secret: invitation.secret, name: 'Phone' });
  const line = table(second.slug);
  await opened(line);
  await phone.connect(socketConnection(line));
  expect(await settled(bridge, 'admitDevice', { device: toBase64Url(key.publicKey), person })).toBe('accepted');
  await vi.waitFor(() => expect(phone.view).not.toBeNull());

  // The DM leaves: an admitted player keeps the campaign from strangers, not from the DM who opens another.
  bridge.stop();
  await new Promise((done) => setTimeout(done, 300));
  expect(await opened(table(first.slug))).toBe(false);
  expect(line.readyState).toBe(WebSocket.OPEN);
  await online(service.screens(first).bridge);
  await vi.waitFor(() => expect(line.readyState).toBe(WebSocket.CLOSED));
  await phone.close();
}, 60_000);
