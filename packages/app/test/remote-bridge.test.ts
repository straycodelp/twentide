// The DM's screens over the real service: two accounts, connections cut and processes killed under them.
import { rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { DATABASE_FILE, ServiceDatabase, SESSION_COOKIE } from '../../server/src/service/index.ts';
import { RemoteBridge, type RemoteSocket, type RemoteStatus, type Standing } from '../src/dm/remote-bridge.ts';
import { newCharacter, newOperation, online, ORIGIN, settled, TestService, type Device, type Dm } from './service-dm.ts';

let running: TestService;
let sam: Dm;
let kim: Dm;

/** The status that refuses a connection, or 101. */
const statusOf = (slug: string, headers: Record<string, string>): Promise<number> =>
  new Promise((done) => {
    const socket = running.dial(slug, headers);
    socket.once('error', () => {});
    socket.once('unexpected-response', (_request, response) => done(response.statusCode ?? 0));
    socket.once('open', () => {
      socket.close();
      done(101);
    });
  });

beforeAll(async () => {
  running = await TestService.start();
  [sam, kim] = await Promise.all([running.newDm('sam@example.com'), running.newDm('kim@example.com')]);
}, 60_000);

afterAll(() => running.stop());

describe('the DM in a browser', () => {
  it('runs the campaign: commands, their outcome, the history', async () => {
    const { bridge } = running.screens(sam);
    await online(bridge);
    expect(await bridge.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'Of sam@example.com' }, joinUrls: [expect.stringContaining(`${ORIGIN}/c/${sam.slug}/#j=`)] });
    await newCharacter(bridge);
    expect((await bridge.history()).length).toBeGreaterThan(0);
    const { joinUrls: [before] } = await bridge.snapshot();
    await bridge.newInvitation();
    await vi.waitFor(async () => expect((await bridge.snapshot()).joinUrls[0]).not.toBe(before));
    await expect(bridge.submit('setPacks', {})).rejects.toThrow('campaign settings');
    bridge.stop();
  });

  it('is nobody else: not another account, not another site, not who signed out', async () => {
    const mine = { origin: ORIGIN, cookie: sam.cookie };
    expect(await statusOf(sam.slug, mine)).toBe(101);
    expect(await statusOf(kim.slug, mine)).toBe(404);
    expect(await statusOf(sam.slug, { ...mine, cookie: kim.cookie })).toBe(404);
    expect(await statusOf('0'.repeat(32), mine)).toBe(404);
    expect(await statusOf(sam.slug, { origin: ORIGIN })).toBe(401);
    expect(await statusOf(sam.slug, { origin: ORIGIN, cookie: `${SESSION_COOKIE}=${'A'.repeat(43)}` })).toBe(401);
    expect(await statusOf(sam.slug, { origin: 'https://evil.example', cookie: sam.cookie })).toBe(403);
    expect(await statusOf(sam.slug, { cookie: sam.cookie })).toBe(403);
    const { campaigns, sessions } = (await (await running.account(kim.cookie)).json()) as { campaigns: { slug: string }[], sessions: { id: string }[] };
    expect(campaigns.map((c) => c.slug)).toEqual([kim.slug]);
    expect((await running.post('sessions/close', { session: sessions[0]?.id }, sam.cookie)).status).toBe(404);
  });

  it('makes one campaign however many times the same request comes', async () => {
    const input = { operation: newOperation(), name: 'Twice', dmName: 'Sam' };
    const slugs = await Promise.all([1, 2].map(async () => ((await (await running.post('campaigns', input, sam.cookie)).json()) as { slug: string }).slug));
    slugs.push(((await (await running.post('campaigns', input, sam.cookie)).json()) as { slug: string }).slug);
    expect(new Set(slugs).size).toBe(1);
    // The same id from another account is another request.
    const { slug } = (await (await running.post('campaigns', input, kim.cookie)).json()) as { slug: string };
    expect(slug).not.toBe(slugs[0]);
  });

  it('counts a command once when the connection is cut or the process killed under it', async () => {
    const { bridge, sockets } = running.screens(sam);
    await online(bridge);
    const character = await newCharacter(bridge);
    const coins = async (): Promise<number> => {
      const { view } = await bridge.snapshot();
      return (view?.kind === 'dm' && view.state.characters[character]?.coins.gp) || 0;
    };
    const before = await coins();
    const given = 16;
    for (let i = 0; i < given; i++) {
      await online(bridge);
      const giving = settled(bridge, 'gainCoins', { character, coins: { gp: 1 } });
      await new Promise((done) => setTimeout(done, i % 4));
      if (i % 2 === 0) sockets.at(-1)?.terminate();
      else process.kill(running.service.running.get(sam.slug) as number, 'SIGKILL');
      expect(await giving).toBe('accepted');
    }
    await online(bridge);
    expect(await coins()).toBe(before + given);
    bridge.stop();
  }, 90_000);

  it('answers a command asked again with what it did, and refuses its id for another', async () => {
    const { bridge } = running.screens(sam);
    await online(bridge);
    const { campaign, view, restored } = await bridge.snapshot();
    bridge.stop();
    const id = newOperation();
    const ask = (args: unknown): Promise<unknown> => running.askOnce(sam, id, 'submit', args);
    const command = ['renameCampaign', { name: 'New name' }, campaign?.id, view?.at, restored];
    const first = await ask(command);
    expect(first).toMatchObject({ t: 'answer' });
    expect(await ask(command)).toEqual(first);
    expect(await ask(['renameCampaign', { name: 'Another' }, campaign?.id, view?.at, restored])).toMatchObject({ t: 'failed' });
    expect(await ask(['renameCampaign', { name: 'New name' }, 'another', view?.at, restored])).toMatchObject({ t: 'failed', error: 'the campaign was replaced' });
  });

  it('goes on after a command the table cannot read, or one too big for it', async () => {
    const { bridge, sockets } = running.screens(sam);
    await online(bridge);
    const { campaign, restored } = await bridge.snapshot();
    expect(await running.askOnce(sam, newOperation(), 'submit', ['renameCampaign', { name: 'x' }, campaign?.id, { epoch: 'E1', seq: 0 }, restored])).toMatchObject({ t: 'failed' });
    await expect(bridge.submit('x'.repeat(65), {})).rejects.toThrow('could not read');
    await expect(bridge.submit('renameCampaign', { name: 'x'.repeat(1024 * 1024 - 600) })).rejects.toThrow('too big');
    await expect(bridge.submit('renameCampaign', { name: 'x'.repeat(1024 * 1024) })).rejects.toThrow('too big for the server');
    expect(await settled(bridge, 'renameCampaign', { name: 'Still here' })).toBe('accepted');
    expect(sockets).toHaveLength(1);
    bridge.stop();
  });

  it('lets an account make some campaigns, also when it asks for many at once', async () => {
    const cookie = await running.signIn('lee@example.com');
    const make = (): Promise<Response> => running.post('campaigns', { operation: newOperation(), name: 'One more', dmName: 'Lee' }, cookie);
    const statuses = (await Promise.all(Array.from({ length: 5 }, make))).map((r) => r.status);
    expect(statuses.toSorted()).toEqual([200, 200, 200, 403, 403]);
    expect((await make()).status).toBe(403);
  });

  it('stays connected when the service cannot check who it is, and is cut off once it can', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bridge, sockets } = running.screens(sam);
    await online(bridge);
    const beside = new DatabaseSync(join(running.dir, DATABASE_FILE));
    beside.exec('ALTER TABLE roles RENAME TO roles_away');
    await vi.waitFor(() => expect(told).toHaveBeenCalledWith('the connections of the DMs were not checked:', expect.anything()));
    expect([bridge.status, sockets.length]).toEqual(['online', 1]);
    beside.exec('ALTER TABLE roles_away RENAME TO roles');
    beside.exec(`DELETE FROM roles WHERE campaign = '${sam.slug}'`);
    await vi.waitFor(() => expect(bridge.status).toBe('notYours'));
    beside.prepare("INSERT INTO roles SELECT ?, id, 'dm' FROM accounts WHERE email = 'sam@example.com'").run(sam.slug);
    beside.close();
    bridge.stop();
    told.mockRestore();
  });

  it('is cut off at once when the session is closed, and told why', async () => {
    const other = await running.signIn('sam@example.com');
    const { bridge } = running.screens({ ...sam, cookie: other });
    await online(bridge);
    await running.post('sessions/close', { others: true }, sam.cookie);
    await vi.waitFor(() => expect(bridge.status).toBe('signedOut'));
    await expect(bridge.history()).rejects.toThrow('cannot be reached');
    expect((await running.account(sam.cookie)).status).toBe(200);
  });

  it('is cut off soon when another process closes the session, and the record says who was there', async () => {
    const { bridge } = running.screens({ ...sam, cookie: await running.signIn('sam@example.com') });
    await online(bridge);
    const beside = new ServiceDatabase(join(running.dir, DATABASE_FILE));
    const { id } = beside.accounts.invite('sam@example.com');
    const { session } = beside.accounts.accessOf(id).find((a) => a.action === 'openCampaign') ?? {};
    beside.accounts.closeSession(id, session ?? '');
    await vi.waitFor(() => expect(bridge.status).toBe('signedOut'));
    expect(beside.accounts.accessOf(id)[0]).toMatchObject({ action: 'leaveCampaign', session, campaign: sam.slug });
    beside.close();
  });

  it('restores a campaign that does not open, which takes no player meanwhile', async () => {
    const device: Device = {};
    const { bridge } = running.screens(kim, device);
    await online(bridge);
    const folder = join(running.dir, 'campaigns', kim.slug);
    await newCharacter(bridge);
    expect(await bridge.backupNow()).toBe(true);
    bridge.stop();
    process.kill(running.service.running.get(kim.slug) as number, 'SIGKILL');
    await vi.waitFor(() => expect(running.service.running.has(kim.slug)).toBe(false));
    for (const end of ['-wal', '-shm']) rmSync(join(folder, `campaign.db${end}`), { force: true });
    writeFileSync(join(folder, 'campaign.db'), 'not a database');
    const player = (): Promise<number> =>
      new Promise((done) => {
        const socket = new WebSocket(`ws://127.0.0.1:${running.port}/c/${kim.slug}/table`);
        socket.once('error', () => done(503));
        socket.once('open', () => {
          socket.close();
          done(101);
        });
      });
    expect(await player()).toBe(503);
    const again = running.screens(kim, device).bridge;
    await online(again);
    expect(await again.snapshot()).toMatchObject({ phase: 'damaged', view: null });
    expect(await player()).toBe(503);
    const picked = await again.pickBackup();
    expect(picked).toMatchObject({ name: 'Of kim@example.com', newKeys: false });
    const restore = newOperation();
    expect(await running.askOnce(kim, restore, 'restoreBackup', [picked?.id])).toMatchObject({ t: 'answer' });
    // As a browser that did not hear the answer, to a new process.
    const ended = running.service.running.get(kim.slug) as number;
    process.kill(ended, 'SIGKILL');
    // Until the service knows it is gone, it still passes connections on to it.
    await vi.waitFor(() => expect(running.service.running.get(kim.slug)).not.toBe(ended));
    expect(await running.askOnce(kim, restore, 'restoreBackup', [picked?.id])).toMatchObject({ t: 'answer' });
    await vi.waitFor(async () => expect((await again.snapshot()).phase).toBe('open'));
    await vi.waitFor(async () => {
      const { view } = await again.snapshot();
      expect(view?.kind === 'dm' && Object.keys(view.state.characters)).toHaveLength(1);
    });
    expect(await player()).toBe(101);
  });
});

describe('a connection that is refused', () => {
  /** Connections that never open. */
  const refused = (standing: () => Promise<Standing>) => {
    let made = 0;
    const bridge = new RemoteBridge({
      connect: () => {
        made++;
        return { send: () => {}, close: () => {}, addEventListener: (type: string, listener: (event: unknown) => void) => void (type === 'close' && setTimeout(() => listener({ code: 1006 }))) } as unknown as RemoteSocket;
      },
      standing,
      files: { pickPack: async () => null, pickBackup: async () => null, saveBackup: async () => {} },
      retryMs: 1,
      standingMs: 10,
    });
    return { bridge, made: () => made };
  };

  it('is not tried again by who is not the DM any more, or not signed in', async () => {
    for (const standing of ['notYours', 'signedOut'] as const) {
      const { bridge, made } = refused(async () => standing);
      await vi.waitFor(() => expect(bridge.status).toBe(standing));
      await new Promise((done) => setTimeout(done, 30));
      expect(made()).toBe(1);
    }
  });

  it('is tried again, and says so all along, while the others of the account hold every place', async () => {
    const seen: RemoteStatus[] = [];
    let standing: Standing = 'crowdedOut';
    const { bridge, made } = refused(async () => standing);
    bridge.onStatus((status) => void seen.push(status));
    await vi.waitFor(() => expect(made()).toBeGreaterThan(3));
    expect(seen).toEqual(['offline', 'crowdedOut']);
    standing = 'dm';
    await vi.waitFor(() => expect(bridge.status).toBe('offline'));
    bridge.stop();
  });

  it('is tried again when the server does not say who this is', async () => {
    const { bridge, made } = refused(() => new Promise(() => {}));
    await vi.waitFor(() => expect(made()).toBeGreaterThan(2));
    bridge.stop();
  });
});

describe('a call the server does not take', () => {
  /** A server of the test's: `close` ends the connection with a code. */
  function fake() {
    const sent: string[][] = [];
    let last: Record<string, (event: unknown) => void> = {};
    const bridge = new RemoteBridge({
      connect: () => {
        const listeners: typeof last = {};
        const calls: string[] = [];
        last = listeners;
        sent.push(calls);
        setTimeout(() => {
          listeners['open']?.({});
          listeners['message']?.({ data: JSON.stringify({ t: 'snapshot', snapshot: { outbox: [] } }) });
        });
        return { send: (text: string) => void calls.push(text), close: () => {}, addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] = listener) } as unknown as RemoteSocket;
      },
      standing: async () => 'dm',
      files: { pickPack: async () => null, pickBackup: async () => null, saveBackup: async () => {} },
      retryMs: 1,
    });
    return { bridge, sent, close: (code: number) => last['close']?.({ code }) };
  }

  it('fails when the connection is closed over it, and is not sent again', async () => {
    for (const code of [1008, 1009]) {
      const { bridge, sent, close } = fake();
      await online(bridge);
      const asked = bridge.history();
      close(code);
      await expect(asked).rejects.toThrow('did not take');
      await vi.waitFor(() => expect(sent).toHaveLength(2));
      await online(bridge);
      expect(sent[1]).toEqual([]);
      bridge.stop();
    }
  });

  it('is given up after some connections lost with it', async () => {
    const { bridge, sent, close } = fake();
    await online(bridge);
    const asked = bridge.history();
    const failed = expect(asked).rejects.toThrow('did not answer');
    for (let i = 1; i <= 5; i++) {
      close(1006);
      await vi.waitFor(() => expect(sent).toHaveLength(i + 1));
      await online(bridge);
    }
    await failed;
    expect(sent.map((calls) => calls.length)).toEqual([1, 1, 1, 1, 1, 0]);
    bridge.stop();
  });
});
