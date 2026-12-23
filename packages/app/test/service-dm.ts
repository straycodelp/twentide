// The real service with its accounts, and the DM's screens over it.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, vi } from 'vitest';
import { WebSocket } from 'ws';
import { newId } from '@twentide/core';
import type { PickedBackup, PickedPack } from '@twentide/server/bridge';
import { bundle } from '../../server/scripts/bundle.ts';
import { FILE_NAME_HEADER, NO_LIMITS, parseServiceKeys, Service, type Plan, type ServiceLimits, type SignInSecrets } from '../../server/src/service/index.ts';
import { RemoteBridge, type RemoteSocket } from '../src/dm/remote-bridge.ts';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
export const ORIGIN = 'https://play.example';

export interface Dm {
  readonly cookie: string
  readonly slug: string
}

/** The files a DM picks and saves; each is read or written at the call. */
export interface Device {
  pack?: Uint8Array
  backup?: Uint8Array
}

export const newOperation = (): string => randomBytes(16).toString('base64url');

export const online = (bridge: RemoteBridge): Promise<void> => vi.waitFor(() => expect(bridge.status).toBe('online'), { timeout: 20_000 });

/** Submits, and waits for what the table made of it, as the screens do. */
export async function settled(bridge: RemoteBridge, type: string, args: Record<string, unknown>): Promise<string> {
  const key = await bridge.submit(type, args);
  return vi.waitFor(
    async () => {
      const item = (await bridge.snapshot()).outbox.find((i) => i.command === key);
      if (!item || item.status === 'sent') throw new Error(`"${type}" has no answer`);
      return item.status;
    },
    { timeout: 20_000, interval: 5 },
  );
}

export async function newCharacter(bridge: RemoteBridge): Promise<string> {
  const id = newId('chr', new Uint8Array(randomBytes(16)));
  const abilities = { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 8 };
  expect(await settled(bridge, 'createCharacter', { id, name: 'Vex', species: 'srd52:species/human', background: 'srd52:background/sage', abilities, class: 'srd52:class/wizard', hp: 'average' })).toBe('accepted');
  return id;
}

export class TestService {
  readonly dir: string;
  readonly service: Service;
  /** The text of the file of the service keys. */
  readonly keys: string;
  readonly #root: string;
  readonly #mails: SignInSecrets[];
  readonly #open: RemoteBridge[] = [];
  port = 0;

  private constructor(root: string, keys: string, service: Service, mails: SignInSecrets[]) {
    this.keys = keys;
    this.#root = root;
    this.dir = join(root, 'data');
    this.service = service;
    this.#mails = mails;
  }

  /** `fill` puts in the folder what the service starts from, and returns its keys. */
  static async start(limits: Partial<ServiceLimits> = {}, plan: Partial<Plan> = { campaigns: 3 }, fill: (dir: string) => Promise<string> = async () => randomBytes(32).toString('base64url')): Promise<TestService> {
    const root = mkdtempSync(join(tmpdir(), 'twentide-remote-'));
    const worker = join(root, 'worker.mjs');
    mkdirSync(join(root, 'data'));
    await bundle(at('../../server/src/service/worker.ts'), worker);
    const keys = await fill(join(root, 'data'));
    const mails: SignInSecrets[] = [];
    const service = Service.open({
      dir: join(root, 'data'),
      worker,
      keys: parseServiceKeys(keys),
      packs: [at('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
      code: 'test',
      appDir: null,
      origin: ORIGIN,
      registration: 'open',
      mailer: async (mail) => void mails.push(mail),
      plan: { ...NO_LIMITS, ...plan },
      limits: { signInsPerMinute: 1000, clientPerMinute: 10_000, recheckMs: 100, ...limits },
    });
    const started = new TestService(root, keys, service, mails);
    started.port = await service.listen('127.0.0.1', 0);
    return started;
  }

  async stop(): Promise<void> {
    for (const bridge of this.#open) bridge.stop();
    await this.service.stop();
    rmSync(this.#root, { recursive: true, force: true });
  }

  post = (path: string, body: unknown, cookie = ''): Promise<Response> =>
    fetch(`http://127.0.0.1:${this.port}/api/${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  account = (cookie: string): Promise<Response> => fetch(`http://127.0.0.1:${this.port}/api/account`, { headers: { cookie } });

  signIn = async (email: string): Promise<string> => {
    const { request } = (await (await this.post('sign-in', { email })).json()) as { request: string };
    const entered = await this.post('sign-in/code', { request, code: this.#mails.findLast((m) => m.email === email)?.code });
    return entered.headers.get('set-cookie')?.split(';')[0] ?? '';
  };

  newDm = async (email: string): Promise<Dm> => {
    const cookie = await this.signIn(email);
    const { slug } = (await (await this.post('campaigns', { operation: newOperation(), name: `Of ${email}`, dmName: 'Sam' }, cookie)).json()) as { slug: string };
    return { cookie, slug };
  };

  dial = (slug: string, headers: Record<string, string>): WebSocket => new WebSocket(`ws://127.0.0.1:${this.port}/c/${slug}/dm`, { headers });

  /** One call on a connection of its own, and the message that answers it. */
  askOnce = ({ slug, cookie }: Dm, id: string, call: string, args: unknown): Promise<unknown> =>
    new Promise((done) => {
      const socket = this.dial(slug, { origin: ORIGIN, cookie });
      socket.once('open', () => socket.send(JSON.stringify({ id, call, args })));
      socket.on('message', (data) => {
        const message = JSON.parse(String(data)) as { t: string, id?: string };
        if (message.id !== id) return;
        socket.close();
        done(message);
      });
    });

  /** Sends a pack or a backup, or takes the backup when there is no `body`. */
  file = ({ slug, cookie }: Dm, kind: 'pack' | 'backup', body?: Uint8Array, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> =>
    fetch(`http://127.0.0.1:${this.port}/c/${slug}/dm/${kind}`, {
      headers: { cookie, ...(body && { origin: ORIGIN, [FILE_NAME_HEADER]: `my%20${kind}` }), ...headers },
      ...(body && { method: 'POST', body: new Uint8Array(body) }),
      ...(signal && { signal }),
    });

  /** The screens of a DM on `device`, and the connections they made. */
  screens = (dm: Dm, device: Device = {}): { readonly bridge: RemoteBridge, readonly sockets: WebSocket[] } => {
    const sockets: WebSocket[] = [];
    const sent = async <T>(kind: 'pack' | 'backup'): Promise<T | null> => {
      const content = device[kind];
      return content ? ((await (await this.file(dm, kind, content)).json()) as T) : null;
    };
    const bridge = new RemoteBridge({
      connect: () => {
        const socket = this.dial(dm.slug, { origin: ORIGIN, cookie: dm.cookie });
        socket.on('error', () => {});
        sockets.push(socket);
        return socket as unknown as RemoteSocket;
      },
      standing: async () => {
        const answer = await this.account(dm.cookie);
        if (answer.status === 401) return 'signedOut';
        const { campaigns } = (await answer.json()) as { campaigns: { slug: string }[] };
        return campaigns.some((c) => c.slug === dm.slug) ? 'dm' : 'notYours';
      },
      files: {
        pickPack: () => sent<PickedPack>('pack'),
        pickBackup: () => sent<PickedBackup>('backup'),
        saveBackup: async () => void (device.backup = new Uint8Array(await (await this.file(dm, 'backup')).arrayBuffer())),
      },
      retryMs: 20,
    });
    this.#open.push(bridge);
    return { bridge, sockets };
  };
}
