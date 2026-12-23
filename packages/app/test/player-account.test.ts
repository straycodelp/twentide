// A player with an account, over the real service: a second device finds the campaign and enters without the DM.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { newClientState, signingKeyFromSeed, TableClient, toBase64Url } from '@twentide/core';
import { socketConnection, systemClock, systemRandom } from '../../server/src/index.ts';
import { DATABASE_FILE, ServiceDatabase } from '../../server/src/service/index.ts';
import { join } from 'node:path';
import type { RemoteBridge } from '../src/dm/remote-bridge.ts';
import { parseHash } from '../src/player/join.ts';
import { newCharacter, online, ORIGIN, settled, TestService, type Dm } from './service-dm.ts';

let running: TestService;
let sam: Dm;
let bridge: RemoteBridge;
/** The player's account, and the person the DM made of them. */
let alice = '';
const ALICE = toBase64Url(new Uint8Array(randomBytes(16)));
let hero = '';

interface Listed { readonly playing: readonly { readonly slug: string, readonly name: string, readonly player: string }[], readonly campaigns: readonly { readonly slug: string, readonly admitsKnown: boolean }[] }
const accountOf = async (cookie: string): Promise<Listed> => (await (await running.account(cookie)).json()) as Listed;
const linkNow = async (): Promise<string> => (await bridge.snapshot()).joinUrls[0] ?? '';

/** A new device opens `link`. */
async function device(link: string, headers: Record<string, string> = {}): Promise<TableClient> {
  const parsed = parseHash(new URL(link).hash);
  if (parsed.kind !== 'ok') throw new Error('not an invitation');
  const { table, secret, campaign } = parsed.invitation;
  const socket = new WebSocket(`ws://127.0.0.1:${running.port}/c/${sam.slug}/table`, { headers: { origin: ORIGIN, ...headers } });
  await new Promise((done, fail) => socket.once('open', done).once('error', fail));
  const client = new TableClient(newClientState(campaign.id, table), { key: signingKeyFromSeed(new Uint8Array(randomBytes(32))), random: systemRandom, clock: systemClock, secret, name: 'A device' });
  await client.connect(socketConnection(socket));
  return client;
}

const waiting = async (count: number): Promise<readonly { readonly key: string }[]> =>
  vi.waitFor(async () => {
    const { waiting: found } = await bridge.snapshot();
    expect(found).toHaveLength(count);
    return found;
  });
const enters = (client: TableClient): Promise<void> => vi.waitFor(() => expect(client.view?.kind === 'player' && client.view.me.characters).toEqual([hero]));

beforeAll(async () => {
  running = await TestService.start();
  sam = await running.newDm('sam@example.com');
  alice = await running.signIn('alice@example.com');
  ({ bridge } = running.screens(sam));
  await online(bridge);
  hero = await newCharacter(bridge);
  await settled(bridge, 'addMember', { person: ALICE, name: 'Alice' });
  await settled(bridge, 'assignCharacter', { character: hero, person: ALICE });
}, 60_000);

afterAll(() => running.stop());

it('asks the DM for the first device, then lists the campaign as one the account plays in', async () => {
  const phone = await device(await linkNow(), { cookie: alice });
  const [request] = await waiting(1);
  expect((await accountOf(alice)).playing).toEqual([]);
  expect((await running.post('campaigns/invitation', { campaign: sam.slug }, alice)).status).toBe(404);
  expect(await settled(bridge, 'admitDevice', { device: request?.key, person: ALICE })).toBe('accepted');
  await enters(phone);
  await vi.waitFor(async () => expect((await accountOf(alice)).playing).toEqual([{ slug: sam.slug, name: 'Of sam@example.com', player: 'Alice' }]));
  await phone.close();
});

it('lets a second device in by itself, also after the DM made a new link', async () => {
  const before = await linkNow();
  await bridge.newInvitation();
  await vi.waitFor(async () => expect(await linkNow()).not.toBe(before));
  const answer = (await (await running.post('campaigns/invitation', { campaign: sam.slug }, alice)).json()) as { invitation: string, name: string };
  expect(answer).toEqual({ invitation: await linkNow(), name: 'Alice' });
  const tablet = await device(answer.invitation, { cookie: alice });
  await enters(tablet);
  expect((await bridge.snapshot()).waiting).toEqual([]);
  expect((await bridge.history()).filter((e) => e.type === 'admitDevice').map((e) => e.summary['via'])).toEqual([undefined, 'account']);
  expect((await bridge.devices()).map((d) => [d.person, d.byAccount, d.connected])).toEqual([[ALICE, false, false], [ALICE, true, true]]);
  await tablet.close();
});

it('lets nobody else in: not without the account, not with another, not by saying whose device it is', async () => {
  const bob = await running.signIn('bob@example.com');
  const link = await linkNow();
  const strangers = [await device(link), await device(link, { cookie: bob }), await device(link, { cookie: bob, 'x-twentide-person': ALICE, 'X-Twentide-Connection': 'x' })];
  await waiting(3);
  expect(strangers.map((s) => s.admission)).toEqual(['waiting', 'waiting', 'waiting']);
  expect((await running.post('campaigns/invitation', { campaign: sam.slug }, bob)).status).toBe(404);
  expect((await running.post('campaigns/invitation', { campaign: sam.slug })).status).toBe(401);
  expect((await accountOf(bob)).playing).toEqual([]);
  for (const s of strangers) await s.close();
  await waiting(0);
});

it('asks the DM again when the DM wants to be asked, which only a DM may say', async () => {
  expect((await running.post('campaigns/admit-known', { campaign: sam.slug, admit: false }, alice)).status).toBe(404);
  expect((await running.post('campaigns/admit-known', { campaign: sam.slug, admit: 'no' }, sam.cookie)).status).toBe(400);
  expect((await accountOf(sam.cookie)).campaigns[0]?.admitsKnown).toBe(true);
  expect((await running.post('campaigns/admit-known', { campaign: sam.slug, admit: false }, sam.cookie)).status).toBe(200);
  expect((await accountOf(sam.cookie)).campaigns[0]?.admitsKnown).toBe(false);
  const laptop = await device(await linkNow(), { cookie: alice });
  await waiting(1);
  await laptop.close();
  await waiting(0);
  await running.post('campaigns/admit-known', { campaign: sam.slug, admit: true }, sam.cookie);
});

it('does not list the DM as a player of their own campaign', async () => {
  const phone = await device(await linkNow(), { cookie: sam.cookie });
  const [request] = await waiting(1);
  await settled(bridge, 'admitDevice', { device: request?.key, person: ALICE });
  await enters(phone);
  await phone.close();
  expect((await accountOf(sam.cookie)).playing).toEqual([]);
});

it('puts a revoked device out, and asks the DM for the next ones of that player', async () => {
  const tablet = await device(await linkNow(), { cookie: alice });
  await enters(tablet);
  const own = (await bridge.devices()).find((d) => d.connected);
  expect(await settled(bridge, 'revokeDevice', { device: own?.key })).toBe('accepted');
  await vi.waitFor(() => expect(tablet.connected).toBe(false));
  expect((await bridge.devices()).map((d) => d.key)).not.toContain(own?.key);
  const again = await device(await linkNow(), { cookie: alice });
  const [request] = await waiting(1);
  await settled(bridge, 'admitDevice', { device: request?.key, person: ALICE });
  await enters(again);
  await again.close();
});

it('unlinks an account from its player, and links it again only when asked and from an admitted device', async () => {
  const carol = await running.signIn('carol@example.com');
  const enter = async (): Promise<void> => {
    const shared = await device(await linkNow(), { cookie: carol });
    const [request] = await waiting(1);
    await settled(bridge, 'admitDevice', { device: request?.key, person: ALICE });
    await enters(shared);
    await shared.close();
  };
  await enter();
  await vi.waitFor(async () => expect((await accountOf(carol)).playing).toHaveLength(1));
  expect((await running.post('campaigns/unlink', { campaign: sam.slug })).status).toBe(401);
  expect((await running.post('campaigns/unlink', { campaign: sam.slug }, carol)).status).toBe(200);
  expect((await running.post('campaigns/unlink', { campaign: sam.slug }, carol)).status).toBe(404);
  expect((await running.post('campaigns/invitation', { campaign: sam.slug }, carol)).status).toBe(404);
  await enter();
  expect((await accountOf(carol)).playing).toEqual([]);
  expect((await running.post('campaigns/relink', { campaign: sam.slug }, carol)).status).toBe(200);
  expect((await running.post('campaigns/relink', { campaign: sam.slug }, carol)).status).toBe(404);
  expect((await accountOf(carol)).playing).toEqual([]);
  await enter();
  await vi.waitFor(async () => expect((await accountOf(carol)).playing).toHaveLength(1));
  // Another account of the same player is not touched.
  expect((await accountOf(alice)).playing).toHaveLength(1);
});

it('forgets a player who is removed: neither the list nor the invitation is theirs any more', async () => {
  const link = await linkNow();
  expect(await settled(bridge, 'removeMember', { person: ALICE })).toBe('accepted');
  await vi.waitFor(async () => expect((await accountOf(alice)).playing).toEqual([]));
  expect((await running.post('campaigns/invitation', { campaign: sam.slug }, alice)).status).toBe(404);
  await vi.waitFor(async () => expect(await linkNow()).not.toBe(link));
  const back = await device(await linkNow(), { cookie: alice });
  await waiting(1);
  await back.close();
});

it('writes in the record of access who came in by their account, and what the DM changed', () => {
  const beside = new ServiceDatabase(join(running.dir, DATABASE_FILE));
  const of = (email: string): string[] => beside.accounts.accessOf(beside.accounts.find(email)?.id ?? '').map((a) => a.action);
  expect(of('alice@example.com').toReversed()).toEqual(['signIn', 'playCampaign', 'admitDevice', 'admitDevice']);
  expect(of('carol@example.com').toReversed()).toEqual(['signIn', 'playCampaign', 'unlinkCampaign', 'relinkCampaign', 'playCampaign']);
  expect(of('sam@example.com')).toEqual(expect.arrayContaining(['newInvitation', 'askKnown', 'admitKnown']));
  beside.close();
});
