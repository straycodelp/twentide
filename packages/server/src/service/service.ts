// Many campaigns behind one server. The service serves the app, knows which campaigns there are and passes each
// connection on to the process of its campaign; it opens none of their data itself.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { pageHandler, pathOf, SECURITY_HEADERS, TABLE_PATH } from '../http.ts';
import { CampaignRefused, Campaigns, type CampaignLimits } from './campaigns.ts';
import { clientAddress, clientOf, Clients, proxyList, type ClientLimits } from './clients.ts';
import { ServiceDatabase } from './database.ts';
import { forwardUpgrade, refuseUpgrade } from './forward.ts';
import { campaignKeys, type ServiceKey } from './keys.ts';
import { takeLock, type Lock } from './lock.ts';
import type { NewCampaign } from './messages.ts';
import { WorkerProcess, type WorkerLimits } from './worker-process.ts';

/** How long the service that had the data before may take to let it go. */
const LOCK_WAIT_MS = 10_000;

export type ServiceLimits = WorkerLimits & CampaignLimits & ClientLimits;

export const SERVICE_LIMITS: ServiceLimits = {
  memoryMb: 512,
  openMs: 60_000,
  pingMs: 5000,
  hangMs: 30_000,
  stopMs: 15_000,
  open: 40,
  opening: 2,
  idleMs: 10 * 60_000,
  connections: 2000,
  clientConnections: 100,
  clientPerMinute: 200,
};

export interface ServiceOptions {
  /** The folder of the service's data, which exists. */
  readonly dir: string
  /** The first seals. */
  readonly keys: readonly ServiceKey[]
  /** The files of the packs the program brings. */
  readonly packs: readonly string[]
  readonly code: string
  /** The built app; null serves no page. */
  readonly appDir: string | null
  /** The address people reach the service at, such as `https://example.com`. */
  readonly origin: string
  /** The addresses or networks of the proxies in front of the service, which say who connects. */
  readonly proxies?: readonly string[]
  /** The built `worker.ts`. */
  readonly worker: string
  readonly limits?: Partial<ServiceLimits>
}

export interface CreatedCampaign {
  readonly slug: string
  /** The link that asks to join it. */
  readonly invitation: string
}

const SLUG_BYTES = 16;
const SLUG = /^[0-9a-f]{32}$/;
/** The address of a campaign's table, with the campaign's slug. */
const CAMPAIGN_TABLE = new RegExp(`^/c/([^/]+)${TABLE_PATH}$`);
/** The address of a campaign, and what is asked for there. */
const CAMPAIGN_PAGE = /^\/c\/([^/]*)(\/.*)?$/;

export class Service {
  readonly #options: ServiceOptions;
  readonly #lock: Lock;
  readonly #database: ServiceDatabase;
  readonly #campaigns: Campaigns;
  readonly #server: Server;
  /** Where the local sockets are: only this user enters. */
  readonly #sockets: string;
  readonly #connections = new Set<Duplex>();
  readonly #clients: Clients;
  readonly #proxies: BlockList;
  readonly #files: (request: IncomingMessage, response: ServerResponse) => void;
  #warned = false;

  private constructor(options: ServiceOptions, lock: Lock, database: ServiceDatabase) {
    this.#options = options;
    this.#lock = lock;
    this.#database = database;
    this.#sockets = mkdtempSync(join(tmpdir(), 'twentide-'));
    const limits = { ...SERVICE_LIMITS, ...options.limits };
    this.#campaigns = new Campaigns((slug, create) => this.#startWorker(slug, create, limits), limits);
    this.#clients = new Clients(limits);
    this.#proxies = proxyList(options.proxies ?? []);
    this.#files = pageHandler(options.appDir);
    this.#server = createServer((request, response) => this.#page(request, response));
    this.#server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => void this.#connect(request, socket, head));
  }

  /** Takes the data in `dir`, which one service at a time may have. */
  static open(options: ServiceOptions): Service {
    const lock = takeLock(join(options.dir, 'lock.db'), LOCK_WAIT_MS);
    let database: ServiceDatabase | null = null;
    try {
      database = new ServiceDatabase(join(options.dir, 'service.db'));
      database.useKeys(options.keys.map((k) => k.id));
      return new Service(options, lock, database);
    } catch (error) {
      database?.close();
      lock.release();
      throw error;
    }
  }

  /** The processes of the campaigns open now. */
  get running(): ReadonlyMap<string, number | undefined> {
    return this.#campaigns.running;
  }

  /** Returns the port taken: `port`, or a free one for 0. */
  async listen(address: string, port: number): Promise<number> {
    await new Promise<void>((done, fail) => {
      this.#server.once('error', fail);
      this.#server.listen(port, address, () => {
        this.#server.off('error', fail);
        done();
      });
    });
    return (this.#server.address() as AddressInfo).port;
  }

  /** The campaign exists once it is in the service's database: a folder without it is what a failure left. */
  async create(input: NewCampaign): Promise<CreatedCampaign> {
    const slug = randomBytes(SLUG_BYTES).toString('hex');
    const dir = this.#dirOf(slug);
    mkdirSync(dir, { recursive: true });
    try {
      const { invitation, release } = await this.#campaigns.hold(slug, input);
      this.#database.addCampaign(slug, new Date());
      release();
      return { slug, invitation };
    } catch (error) {
      await this.#campaigns.close(slug);
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  }

  /** Stops every campaign once what it is doing is stored; its devices are told it will be back. */
  async stop(): Promise<void> {
    const closed = new Promise<void>((done) => this.#server.close(() => done()));
    await this.#campaigns.stop();
    this.#server.closeAllConnections();
    for (const socket of this.#connections) socket.destroy();
    await closed;
    this.#database.close();
    rmSync(this.#sockets, { recursive: true, force: true });
    this.#lock.release();
  }

  #dirOf(slug: string): string {
    return join(this.#options.dir, 'campaigns', slug);
  }

  #startWorker(slug: string, create: NewCampaign | null, limits: WorkerLimits): WorkerProcess {
    const { keys, packs, code, origin, worker } = this.#options;
    const name = randomBytes(SLUG_BYTES).toString('hex');
    return new WorkerProcess(
      worker,
      {
        t: 'open',
        dir: this.#dirOf(slug),
        keys: campaignKeys(keys, slug),
        packs,
        code,
        page: `${origin}/c/${slug}/`,
        socket: process.platform === 'win32' ? `\\\\.\\pipe\\twentide-${name}` : join(this.#sockets, name),
        create,
      },
      limits,
    );
  }

  /** The app is the same everywhere: under a campaign's address its files are asked for there. */
  #page(request: IncomingMessage, response: ServerResponse): void {
    const [found, slug = '', rest] = CAMPAIGN_PAGE.exec(pathOf(request) ?? '') ?? [];
    if (found === undefined) return this.#files(request, response);
    if (!this.#isCampaign(slug)) response.writeHead(404, SECURITY_HEADERS).end();
    else if (rest === undefined) response.writeHead(308, { ...SECURITY_HEADERS, Location: `/c/${slug}/` }).end();
    else {
      request.url = rest;
      this.#files(request, response);
    }
  }

  #isCampaign(slug: string): boolean {
    return SLUG.test(slug) && this.#database.hasCampaign(slug);
  }

  /** Who connects, as counted by the limits. */
  #clientOf(request: IncomingMessage): string {
    const remote = request.socket.remoteAddress ?? '';
    const forwarded = request.headers['x-forwarded-for'];
    const address = clientAddress(remote, Array.isArray(forwarded) ? forwarded.join() : forwarded, this.#proxies);
    if (forwarded !== undefined && address === clientAddress(remote, undefined, this.#proxies) && !this.#warned) {
      // Behind a proxy not named as one, everybody would share the limits of one address.
      this.#warned = true;
      console.error(`${remote} says who it connects for, and is not among the proxies: its connections are counted as its own`);
    }
    return clientOf(address);
  }

  /** The campaign a request connects to, or the status that refuses it. */
  #campaignOf(request: IncomingMessage): string | number {
    const pathname = pathOf(request);
    if (pathname === null) return 400;
    const slug = CAMPAIGN_TABLE.exec(pathname)?.[1];
    if (slug === undefined || !this.#isCampaign(slug)) return 404;
    // A browser's connection must come from a page of the service; apps send no Origin.
    const { origin } = request.headers;
    return origin === undefined || origin === this.#options.origin ? slug : 403;
  }

  async #connect(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => socket.destroy());
    this.#connections.add(socket);
    socket.once('close', () => this.#connections.delete(socket));
    const client = this.#clientOf(request);
    const refused = this.#clients.enter(client, Date.now());
    if (refused !== null) return refuseUpgrade(socket, refused);
    socket.once('close', () => this.#clients.leave(client));
    const slug = this.#campaignOf(request);
    if (typeof slug === 'number') return refuseUpgrade(socket, slug);
    let hold;
    try {
      hold = await this.#campaigns.hold(slug);
    } catch (error) {
      if (!(error instanceof CampaignRefused)) console.error(error);
      else if (error.cause) console.error(`campaign ${slug}:`, error.cause);
      return refuseUpgrade(socket, error instanceof CampaignRefused ? 503 : 500);
    }
    try {
      if (!socket.destroyed) await forwardUpgrade(request, socket, head, hold.socket, TABLE_PATH);
    } finally {
      hold.release();
    }
  }
}
