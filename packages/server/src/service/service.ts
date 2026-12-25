// Many campaigns behind one server. The service serves the app, knows which campaigns there are and passes each
// connection on to the process of its campaign; it opens none of their data itself.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtempSync, rmSync, statfsSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { pageHandler, pathOf, refuseUpgrade, DM_PATH, SECURITY_HEADERS, TABLE_PATH } from '../http.ts';
import type { Access, SignedIn } from './accounts.ts';
import { Allowance } from './allowance.ts';
import { ACCOUNT_PAGE, Api, API_PATH, type Made } from './api.ts';
import { CampaignRefused, Campaigns, type CampaignLimits, type Hold } from './campaigns.ts';
import { NO_LIMITS, PlanRefused, type Plan, type PlanLimit } from './plans.ts';
import type { Player } from './players.ts';
import { clientAddress, clientOf, Clients, proxyList, type ClientHeader, type ClientLimits } from './clients.ts';
import { ServiceDatabase, type Maker } from './database.ts';
import { forwardUpgrade } from './forward.ts';
import { accountsSecret, campaignKeys, type ServiceKey } from './keys.ts';
import { takeLock, type Lock } from './lock.ts';
import { Imports } from './imports.ts';
import { mailFailure, type DeletionMailer, type Mailer } from './mail.ts';
import type { NewCampaign } from './messages.ts';
import type { Registration, SignIns } from './sign-in.ts';
import type { CheckLimits } from './check-file.ts';
import { IMPORT_PATH, Transfers, type Refusal, type Sender, type TransferLimits } from './transfers.ts';
import { clearUnrecorded, mark, takeAway, unmark, unrecordedIn } from './unrecorded.ts';
import type { Terms } from '../terms.ts';
import { WorkerProcess, type Told, type WorkerLimits } from './worker-process.ts';

/** How long the service that had the data before may take to let it go. */
const LOCK_WAIT_MS = 10_000;
const MB = 1024 * 1024;

export type ServiceLimits = WorkerLimits & CampaignLimits & ClientLimits & CheckLimits & TransferLimits & {
  /** Attempts to sign in a minute from one address: emails asked for, codes and links tried. */
  readonly signInsPerMinute: number
  /** Changes a minute that one account may ask for from its pages. */
  readonly changesPerMinute: number
  /** Emails the service may send in a day: under what its email provider allows, so that a flood does not use it up. */
  readonly emailsPerDay: number
  /** How often what is open is checked again: a DM's session may be over or the role gone, the plan changed. */
  readonly recheckMs: number
  /** The free space under which whoever watches the service is told that the disk is low. */
  readonly diskFreeMb: number
};

export const SERVICE_LIMITS: ServiceLimits = {
  memoryMb: 512,
  // Less than a campaign has to open, and than it may go without answering: what passes the check opens.
  checkMemoryMb: 384,
  checkMs: 20_000,
  transfers: 4,
  transferMs: 5 * 60_000,
  openMs: 60_000,
  pingMs: 5000,
  hangMs: 30_000,
  stopMs: 15_000,
  // About 200 MB each at the most.
  open: 12,
  openPerAccount: 3,
  opening: 2,
  // As long as a device has to say who it is.
  joinMs: 30_000,
  idleMs: 10 * 60_000,
  brokenMs: 2 * 60_000,
  connections: 2000,
  clientConnections: 100,
  clientPerMinute: 200,
  signInsPerMinute: 20,
  changesPerMinute: 60,
  emailsPerDay: 90,
  recheckMs: 60_000,
  diskFreeMb: 5 * 1024,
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
  /** The one header they say it in; the others are not read. `x-forwarded-for` unless told. */
  readonly clientHeader?: ClientHeader
  /** Who may have an account; `invite` unless told. */
  readonly registration?: Registration
  /** The plan of the accounts that were given none; no limits unless told. */
  readonly plan?: Plan
  readonly mailer: Mailer
  /** Tells an account that it is going to be deleted; without it only the page says so. */
  readonly mailDeletion?: DeletionMailer
  /** Whether emails go out, for whoever watches the service; null when it is not known. */
  readonly mailWorks?: () => boolean | null
  /** What whoever watches the service sends to be told of the emails and the disk; without it nobody is. */
  readonly healthSecret?: string | null
  /** The built `worker.ts`. */
  readonly worker: string
  readonly limits?: Partial<ServiceLimits>
}

export interface CreatedCampaign {
  readonly slug: string
  /** The link that asks to join it. */
  readonly invitation: string
}

export const DATABASE_FILE = 'service.db';
/** The app's page of the account, which sends to sign in who is not. */
const ACCOUNT_PATH = '/campaigns';
/** Asked by whoever watches the service. */
export const HEALTH_PATH = '/health';
/** Where the campaigns are, in the service's data. */
export const CAMPAIGNS_DIR = 'campaigns';
const SLUG_BYTES = 16;
/** How long a connection that is over is still known: what was asked on it may be done after. */
const REMEMBERED_MS = 60_000;
const SLUG = /^[0-9a-f]{32}$/;
/** The address of a campaign's table, or of its DM's screens, with the campaign's slug. */
const CAMPAIGN_SOCKET = new RegExp(`^/c/([^/]+)(${TABLE_PATH}|${DM_PATH})$`);
/** The address of a campaign, and what is asked for there. */
const CAMPAIGN_PAGE = /^\/c\/([^/]*)(\/.*)?$/;

/** A connection the service lets through: to which campaign, as whom, and whose it is, which of a player may not be known. */
type Admitted = { readonly slug: string } & ({ readonly as: 'dm', readonly who: SignedIn } | { readonly as: 'player', readonly who: SignedIn | null });

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Counts what each one does, and says whether it is still within so many a minute. */
function perMinute(clientPerMinute: number): (who: string) => boolean {
  const counted = new Clients({ connections: Infinity, clientConnections: Infinity, clientPerMinute });
  return (who) => {
    const allowed = counted.enter(who, Date.now()) === null;
    if (allowed) counted.leave(who);
    return allowed;
  };
}

export class Service {
  readonly #options: ServiceOptions;
  readonly #lock: Lock;
  readonly #database: ServiceDatabase;
  readonly #campaigns: Campaigns;
  readonly #server: Server;
  /** Where the local sockets are: only this user enters. */
  readonly #sockets: string;
  readonly #connections = new Set<Duplex>();
  /** The connections being served, each until all of it is over and written down. */
  readonly #connecting = new Set<Promise<void>>();
  readonly #clients: Clients;
  readonly #proxies: BlockList;
  readonly #signIns: SignIns;
  readonly #allowance: Allowance;
  /** The processes of the open campaigns, when each started and the terms it was last told. */
  readonly #open = new Map<string, { readonly worker: WorkerProcess, readonly started: number, terms: Terms }>();
  readonly #api: Api;
  /** The campaigns being made, by who asked. */
  readonly #making = new Map<string, Promise<CreatedCampaign>>();
  /** The campaigns whose folder is there before they are recorded. */
  readonly #unrecorded = new Set<string>();
  /** Taking away the folders of the campaigns deleted, one time after the other. */
  #clearing: Promise<void> = Promise.resolve();
  /** The open connections of the DMs. A player's device is admitted in its own right, and stays when a session ends. */
  readonly #dms = new Map<Duplex, { readonly slug: string, readonly dm: SignedIn }>();
  /** Who is behind each of them, by the name its campaign knows it by. */
  readonly #known = new Map<string, Omit<Access, 'action'>>();
  /** What keeps its campaign open for each connection, by the same name. */
  readonly #holds = new Map<string, Hold>();
  readonly #transfers: Transfers;
  readonly #imports: Imports;
  readonly #recheck: ReturnType<typeof setInterval>;
  readonly #files: (request: IncomingMessage, response: ServerResponse) => void;
  #warned = false;

  private constructor(options: ServiceOptions, lock: Lock, database: ServiceDatabase) {
    this.#options = options;
    this.#lock = lock;
    this.#database = database;
    this.#sockets = mkdtempSync(join(tmpdir(), 'twentide-'));
    const limits = { ...SERVICE_LIMITS, ...options.limits };
    this.#campaigns = new Campaigns((slug, create) => this.#startWorker(slug, create, limits), limits, (slug) => database.makerOf(slug));
    this.#clients = new Clients(limits);
    this.#proxies = proxyList(options.proxies ?? []);
    this.#allowance = new Allowance({ database, dirOf: (slug) => this.#dirOf(slug), plan: options.plan ?? NO_LIMITS });
    this.#signIns = database.signIns({ origin: options.origin, secret: accountsSecret(options.keys), registration: options.registration ?? 'invite', emailsPerDay: limits.emailsPerDay });
    this.#api = new Api({
      database,
      signIns: this.#signIns,
      origin: options.origin,
      mailer: options.mailer,
      mailDeletion: options.mailDeletion ?? (async () => {}),
      clientOf: (request) => this.#clientOf(request),
      mayTry: perMinute(limits.signInsPerMinute),
      mayChange: perMinute(limits.changesPerMinute),
      create: (input, maker) => this.#makeOnce(maker, () => this.create(input, maker)),
      importBackup: (backup, maker) => this.#makeOnce(maker, () => this.#imports.use(maker.account, backup, ({ path, name }) => this.create({ name, backup: path }, maker))),
      invitation: (slug, account) => this.#invitationFor(slug, account),
      planUse: (account) => this.#allowance.use(account),
      deleteDue: () => {
        this.#deleteDue();
        this.#clearTraces();
        return this.#clearDeleted();
      },
      isCrowdedOut: (slug) => this.#campaigns.isCrowdedOut(slug),
      closed: (session) => this.#endDms((dm) => dm.session === session),
    });
    this.#imports = new Imports({ folder: join(options.dir, 'imports'), worker: options.worker, keys: options.keys, packs: options.packs, code: options.code, limits });
    this.#transfers = new Transfers({
      limits,
      admitNew: (request) => this.#admitImport(request),
      take: (dm, request, signal) => this.#imports.take(dm.account.id, request, signal),
      admit: (request, slug) => this.#admitTransfer(request, slug),
      hold: (slug) => this.#campaigns.hold(slug, { asDm: true }),
      refused: (request, account, slug, detail) => database.accounts.recordRefused({ account, session: null, client: this.#clientOf(request), detail, ...(slug !== null && { campaign: slug }) }),
      taken: (request, dm, slug) => database.accounts.record({ action: 'downloadBackup', account: dm.account.id, session: dm.session, client: this.#clientOf(request), campaign: slug }),
    });
    this.#recheck = setInterval(() => this.#recheckOpen(), limits.recheckMs);
    this.#files = pageHandler(options.appDir);
    this.#server = createServer((request, response) => this.#page(request, response));
    this.#server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      this.#serve(this.#connect(request, socket, head), socket);
    });
  }

  /** Follows what is served on a connection until it is over. */
  #serve(work: Promise<void>, socket: Duplex): void {
    const connecting = work.catch((error: unknown) => {
      console.error(error);
      socket.destroy();
    });
    this.#connecting.add(connecting);
    void connecting.then(() => this.#connecting.delete(connecting));
  }

  /** Takes the data in `dir`, which one service at a time may have. */
  static open(options: ServiceOptions): Service {
    const lock = takeLock(join(options.dir, 'lock.db'), LOCK_WAIT_MS);
    let database: ServiceDatabase | null = null;
    try {
      const opened = new ServiceDatabase(join(options.dir, DATABASE_FILE));
      database = opened;
      database.useKeys(options.keys.map((k) => k.id));
      clearUnrecorded(join(options.dir, CAMPAIGNS_DIR), (slug) => opened.hasCampaign(slug));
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

  /** Makes the campaign of a request, or finds the one it already made. */
  #makeOnce(maker: Maker, make: () => Promise<CreatedCampaign>): Promise<Made> {
    const made = this.#database.madeFor(maker);
    if (made !== null) return Promise.resolve({ slug: made, again: true });
    const key = `${maker.account}/${maker.operation}`;
    const already = this.#making.get(key);
    if (already) return already.then(({ slug }) => ({ slug, again: true }));
    const limit = this.#refusesCampaign(maker.account);
    if (limit !== null) return Promise.reject(new PlanRefused(limit));
    const making = make().finally(() => this.#making.delete(key));
    this.#making.set(key, making);
    return making.then(({ slug }) => ({ slug, again: false }));
  }

  /** The way in for an account that plays in the campaign, on a device that may not have it. */
  async #invitationFor(slug: string, account: string): Promise<{ readonly invitation: string, readonly name: string } | null> {
    const { players } = this.#database;
    if (!players.of(slug, account)) return null;
    const { invitation, release } = await this.#campaigns.hold(slug);
    release();
    // Read again: opening, the campaign says who its players are.
    const player = players.of(slug, account);
    return player && invitation !== null ? { invitation, name: player.name } : null;
  }

  /** What in its plan keeps `account` from having one more campaign. */
  #refusesCampaign(account: string): PlanLimit | null {
    const beingMade = [...this.#making.keys()].filter((k) => k.startsWith(`${account}/`)).length;
    return this.#allowance.refusesCampaign(account, beingMade);
  }

  /** The campaign exists once it is in the service's database: a folder without it is what a failure left. */
  async create(input: NewCampaign, maker: Maker | null = null): Promise<CreatedCampaign> {
    const slug = randomBytes(SLUG_BYTES).toString('hex');
    const dir = this.#dirOf(slug);
    this.#unrecorded.add(slug);
    try {
      mark(dir);
      const { invitation, release } = await this.#campaigns.hold(slug, { create: input, maker: maker?.account ?? null });
      if (invitation === null) throw new Error('the campaign was made and is not open');
      this.#database.addCampaign(slug, input.name, new Date(), maker);
      this.#tellTerms(slug);
      unmark(dir);
      release();
      return { slug, invitation };
    } catch (error) {
      await this.#campaigns.close(slug);
      rmSync(dir, { recursive: true, force: true });
      throw error;
    } finally {
      this.#unrecorded.delete(slug);
    }
  }

  /** Deletes the campaigns and the accounts whose time has come, these with the campaigns only they are the DM of. */
  #deleteDue(): void {
    const { accounts } = this.#database;
    try {
      for (const slug of this.#database.dueForDeletion(Date.now())) {
        const account = this.#database.makerOf(slug);
        this.#database.removeCampaign(slug, () => mark(this.#dirOf(slug)));
        accounts.record({ action: 'deleteCampaign', account, session: null, client: null, campaign: slug });
      }
      for (const account of accounts.dueForDeletion(Date.now())) {
        const { length } = this.#database.removeAccount(account, (slug) => mark(this.#dirOf(slug)));
        this.#imports.forget(account.id);
        accounts.record({ action: 'deleteAccount', account: account.id, session: null, client: null, detail: `campaigns=${length}` });
      }
    } catch (error) {
      // Tried again at the next check.
      console.error('what was to be deleted was not:', error);
    }
  }

  /** What was not cleared is tried again at the next check. */
  #clearTraces(): void {
    try {
      if (!this.#database.clearTraces()) console.error('what was deleted is still in the files of the service database, which another process is reading');
    } catch (error) {
      console.error('what was deleted is still in the files of the service database:', error);
    }
  }

  /** Tells the accounts about to be deleted, once each. Never throws. */
  async #remind(): Promise<void> {
    const { accounts } = this.#database;
    const { mailDeletion, origin } = this.#options;
    if (!mailDeletion) return;
    try {
      await Promise.all(accounts.takeReminders(Date.now()).map(async ({ id, email, due, language }) => {
        try {
          await mailDeletion({ email, due, page: `${origin}${ACCOUNT_PAGE}`, language: language === 'it' ? 'it' : 'en', reminder: true });
        } catch (error) {
          console.error('a reminder was not sent:', error);
          accounts.record({ action: 'mailFailed', account: id, session: null, client: null, detail: mailFailure(error) });
        }
      }));
    } catch (error) {
      console.error('the accounts about to be deleted were not reminded:', error);
    }
  }

  /** Closes the campaigns deleted, here or by the operator, and takes their folders away. */
  #clearDeleted(): Promise<void> {
    this.#clearing = this.#clearing.then(async () => {
      const deleted = unrecordedIn(join(this.#options.dir, CAMPAIGNS_DIR), (slug) => this.#unrecorded.has(slug) || this.#database.hasCampaign(slug));
      await Promise.all(deleted.map(async (slug) => {
        await this.#campaigns.close(slug);
        takeAway(this.#dirOf(slug));
      }));
    }).catch((error: unknown) => console.error('the campaigns deleted were not taken away:', error));
    return this.#clearing;
  }

  /** Stops every campaign once what it is doing is stored; its devices are told it will be back. */
  async stop(): Promise<void> {
    clearInterval(this.#recheck);
    const closed = new Promise<void>((done) => this.#server.close(() => done()));
    await this.#campaigns.stop();
    this.#server.closeAllConnections();
    for (const socket of this.#connections) socket.destroy();
    await closed;
    await Promise.all(this.#connecting);
    await this.#clearing;
    this.#imports.stop();
    this.#database.close();
    rmSync(this.#sockets, { recursive: true, force: true });
    this.#lock.release();
  }

  #dirOf(slug: string): string {
    return join(this.#options.dir, CAMPAIGNS_DIR, slug);
  }

  #startWorker(slug: string, create: NewCampaign | null, limits: WorkerLimits & CheckLimits): WorkerProcess {
    // Deleted since whoever connects was let in.
    if (create === null && !this.#database.hasCampaign(slug)) throw new Error(`campaign ${slug} is not there`);
    const { keys, packs, code, origin, worker } = this.#options;
    const name = randomBytes(SLUG_BYTES).toString('hex');
    const started = Date.now();
    const terms = this.#allowance.termsOf(slug, started);
    const running = new WorkerProcess(
      worker,
      {
        t: 'open',
        dir: this.#dirOf(slug),
        keys: campaignKeys(keys, slug),
        packs,
        code,
        page: `${origin}/c/${slug}/`,
        socket: process.platform === 'win32' ? `\\\\.\\pipe\\twentide-${name}` : join(this.#sockets, name),
        check: { checkMemoryMb: limits.checkMemoryMb, checkMs: limits.checkMs },
        terms,
        create,
      },
      limits,
      (told) => this.#told(slug, told),
    );
    const open = { worker: running, started, terms };
    this.#open.set(slug, open);
    this.#noteReadOnly(slug, terms);
    void running.gone.then((asked) => {
      if (!asked) console.error(`campaign ${slug}: its process ended without being asked to`);
      if (this.#open.get(slug) === open) this.#open.delete(slug);
    });
    return running;
  }

  /** Tells an open campaign what it may do now, when that changed. Never throws: a campaign just made must not be undone by it. */
  #tellTerms(slug: string): void {
    const open = this.#open.get(slug);
    if (!open) return;
    try {
      const terms = this.#allowance.termsOf(slug, open.started);
      if (terms.players === open.terms.players && terms.readOnly === open.terms.readOnly) return;
      open.terms = terms;
      open.worker.setTerms(terms);
      this.#noteReadOnly(slug, terms);
    } catch (error) {
      // It goes on as it was told last, and is checked again the next time.
      console.error(`campaign ${slug}: its plan was not checked:`, error);
    }
  }

  /** Writes when a campaign can only be read, and when it is written again: as it opens, or while it is open. */
  #noteReadOnly(slug: string, { readOnly }: Terms): void {
    const { accounts } = this.#database;
    try {
      if (accounts.readOnlyOf(slug) === readOnly) return;
      const event = { account: this.#database.makerOf(slug), session: null, client: null, campaign: slug };
      accounts.record(readOnly === null ? { ...event, action: 'writable' } : { ...event, action: 'readOnly', detail: readOnly });
    } catch (error) {
      console.error(`campaign ${slug}: what its plan allows was not written:`, error);
    }
  }

  /** Writes, once a day, what each account with campaigns has. */
  #measure(): void {
    const { accounts } = this.#database;
    try {
      const done = accounts.measuredSince(new Date().setUTCHours(0, 0, 0, 0));
      for (const { id } of accounts.all()) if (!done.has(id) && this.#database.madeCount(id) > 0) this.#measureOne(id);
    } catch (error) {
      console.error('the use of the accounts was not written:', error);
    }
  }

  /** One that cannot be measured does not keep the others from it, and is tried again at the next check. */
  #measureOne(account: string): void {
    try {
      const { campaigns, space } = this.#allowance.use(account);
      this.#database.accounts.record({ action: 'usage', account, session: null, client: null, detail: `campaigns=${campaigns} space=${Math.ceil(space / MB)}MB` });
    } catch (error) {
      console.error(`the use of the account ${account} was not written:`, error);
    }
  }

  /** Writes down what a campaign says of itself. */
  #told(slug: string, told: Told): void {
    try {
      if (told.t === 'name') return this.#database.nameCampaign(slug, told.name);
      if (told.t === 'players') return this.#database.players.keep(slug, told.players);
      if (told.t === 'noted') return this.#noted(slug, told);
      if (told.t === 'admitted') return this.#holds.get(told.by)?.admitted();
      const who = this.#known.get(told.by);
      if (who?.campaign !== slug) return;
      if (told.t === 'player') this.#playing(slug, who, told);
      else this.#database.accounts.record({ ...who, action: told.action });
    } catch (error) {
      // The name is told again at the next opening.
      console.error(`campaign ${slug}: what it said was not written:`, error);
    }
  }

  /** Of a campaign, not of who asked: it is under the plan of who made it. */
  #noted(slug: string, { action, detail }: Told & { readonly t: 'noted' }): void {
    const { accounts } = this.#database;
    const event = { account: this.#database.makerOf(slug), session: null, client: null, campaign: slug, detail };
    if (action === 'refused') accounts.recordRefused(event);
    else accounts.record({ ...event, action });
  }

  /** An admitted device of a player is signed in: from now on the account is theirs here. A DM looking at it is not. */
  #playing(slug: string, who: Omit<Access, 'action'>, player: Player): void {
    const { accounts, players } = this.#database;
    if (who.account === null || who.session === null || !accounts.stillOpen(who.session) || accounts.isDm(slug, who.account)) return;
    if (players.tie(slug, who.account, player)) accounts.record({ ...who, action: 'playCampaign' });
  }

  /** The app is the same everywhere: under a campaign's address its files are asked for there. */
  #page(request: IncomingMessage, response: ServerResponse): void {
    const pathname = pathOf(request) ?? '';
    if (pathname === IMPORT_PATH) return this.#serve(this.#transfers.receive(request, response), request.socket);
    if (pathname.startsWith(API_PATH)) return void this.#api.answer(request, response, pathname.slice(API_PATH.length));
    if (pathname === HEALTH_PATH) return this.#health(request, response);
    if (pathname === '/') return void response.writeHead(302, { ...SECURITY_HEADERS, Location: ACCOUNT_PATH }).end();
    const file = Transfers.read(pathname);
    if (file) {
      const { socket } = request;
      // The connection may then carry the requests of others, when a proxy keeps it.
      return this.#serve(this.#transfers.answer(request, response, file).finally(() => this.#dms.delete(socket)), socket);
    }
    const [found, slug = '', rest] = CAMPAIGN_PAGE.exec(pathname) ?? [];
    if (found === undefined) return this.#files(request, response);
    if (!this.#isCampaign(slug)) response.writeHead(404, SECURITY_HEADERS).end();
    else if (rest === undefined) response.writeHead(308, { ...SECURITY_HEADERS, Location: `/c/${slug}/` }).end();
    else {
      request.url = rest;
      this.#files(request, response);
    }
  }

  /**
   * 503 when the service's data cannot be read. Emails and the disk are only said, since whoever is signed in goes on,
   * and to who has the secret alone: they tell a stranger when a flood has worked.
   */
  #health(request: IncomingMessage, response: ServerResponse): void {
    let data = true;
    try {
      this.#database.check();
    } catch (error) {
      data = false;
      console.error('the service database cannot be read:', error);
    }
    const said = { data: data ? 'ok' : 'failing', ...(this.#isWatcher(request) && { mail: this.#mail(), disk: this.#disk() }) };
    response.writeHead(data ? 200 : 503, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(said));
  }

  /** Whoever asks sends the secret as `Authorization: Bearer <secret>`. */
  #isWatcher({ headers: { authorization = '' } }: IncomingMessage): boolean {
    const { healthSecret = null } = this.#options;
    return healthSecret !== null && timingSafeEqual(digest(authorization), digest(`Bearer ${healthSecret}`));
  }

  #mail(): 'ok' | 'failing' | 'unknown' {
    const works = this.#options.mailWorks?.() ?? null;
    return works === null ? 'unknown' : works ? 'ok' : 'failing';
  }

  /** Whether the disk of the data has room. */
  #disk(): 'ok' | 'low' | 'unknown' {
    try {
      const { bavail, bsize } = statfsSync(this.#options.dir);
      return bavail * bsize < (this.#options.limits?.diskFreeMb ?? SERVICE_LIMITS.diskFreeMb) * MB ? 'low' : 'ok';
    } catch (error) {
      console.error('the free space of the disk cannot be read:', error);
      return 'unknown';
    }
  }

  #isCampaign(slug: string): boolean {
    return SLUG.test(slug) && this.#database.hasCampaign(slug);
  }

  /** Who connects, as counted by the limits. */
  #clientOf(request: IncomingMessage): string {
    const remote = request.socket.remoteAddress ?? '';
    const forwarded = request.headers[this.#options.clientHeader ?? 'x-forwarded-for'];
    const address = clientAddress(remote, Array.isArray(forwarded) ? forwarded.join() : forwarded, this.#proxies);
    if (forwarded !== undefined && address === clientAddress(remote, undefined, this.#proxies) && !this.#warned) {
      // Behind a proxy not named as one, everybody would share the limits of one address.
      this.#warned = true;
      console.error(`${remote} says who it connects for, and is not among the proxies: its connections are counted as its own`);
    }
    return clientOf(address);
  }

  #recheckOpen(): void {
    this.#deleteDue();
    this.#clearTraces();
    void this.#remind();
    this.#recheckDms();
    void this.#clearDeleted();
    this.#forgetSignIns();
    for (const slug of this.#open.keys()) this.#tellTerms(slug);
    this.#measure();
  }

  /** Also while nobody asks to sign in: the requests hold addresses. */
  #forgetSignIns(): void {
    try {
      this.#signIns.purge();
    } catch (error) {
      console.error('the requests to sign in were not forgotten:', error);
    }
  }

  /** Ends the connections of the DMs whose session is over, or whose role is gone. */
  #recheckDms(): void {
    const { accounts } = this.#database;
    try {
      this.#endDms((dm, slug) => !accounts.stillOpen(dm.session) || !accounts.isDm(slug, dm.account.id));
    } catch (error) {
      // Such as the database held by another process: they are checked again the next time.
      console.error('the connections of the DMs were not checked:', error);
    }
  }

  /** Ends the connections of the DMs that `over` names. */
  #endDms(over: (dm: SignedIn, slug: string) => boolean): void {
    for (const [socket, { dm, slug }] of this.#dms) if (over(dm, slug)) socket.destroy();
  }

  /** What a request connects to, or the status that refuses it. */
  async #admit(request: IncomingMessage): Promise<Admitted | number> {
    const pathname = pathOf(request);
    if (pathname === null) return 400;
    const [, slug, path] = CAMPAIGN_SOCKET.exec(pathname) ?? [];
    if (slug === undefined || !this.#isCampaign(slug)) return 404;
    // A browser's connection must come from a page of the service; the players' apps send no Origin.
    const { origin } = request.headers;
    if (origin !== this.#options.origin && !(origin === undefined && path === TABLE_PATH)) return 403;
    if (path === TABLE_PATH) return { slug, as: 'player', who: await this.#playerSignedIn(request) };
    const dm = await this.#signIns.signedIn(request.headers.cookie);
    if (!dm) return 401;
    return this.#database.accounts.isDm(slug, dm.account.id) ? { slug, as: 'dm', who: dm } : 404;
  }

  /** Whose account a player is signed in to. A player needs none, so nothing here refuses them. */
  async #playerSignedIn(request: IncomingMessage): Promise<SignedIn | null> {
    try {
      return await this.#signIns.signedIn(request.headers.cookie);
    } catch (error) {
      console.error('the account of a player was not read:', error);
      return null;
    }
  }

  /** The DM who sends or takes a file. Until it is over, its connection ends with the session. */
  async #admitTransfer(request: IncomingMessage, slug: string): Promise<Sender | Refusal> {
    if (!this.#isCampaign(slug)) return 404;
    // A browser names no origin when it only reads; the cookie is not sent for a page of another site.
    if (request.method !== 'GET' && request.headers.origin !== this.#options.origin) return 403;
    const dm = await this.#signIns.signedIn(request.headers.cookie);
    if (!dm) return 401;
    if (!this.#database.accounts.isDm(slug, dm.account.id)) return 404;
    // A campaign that can only be read is still saved.
    if (request.method !== 'GET' && this.#allowance.termsOf(slug, this.#open.get(slug)?.started ?? null).readOnly === 'lapsed') return { dm, limit: 'lapsed' };
    this.#dms.set(request.socket, { slug, dm });
    return { dm, room: this.#allowance.roomIn(slug) };
  }

  /** Who sends a backup to make a campaign from; told before it is sent that no more can be made. */
  async #admitImport(request: IncomingMessage): Promise<Sender | Refusal> {
    if (request.headers.origin !== this.#options.origin) return 403;
    const dm = await this.#signIns.signedIn(request.headers.cookie);
    if (!dm) return 401;
    const limit = this.#refusesCampaign(dm.account.id);
    return limit === null ? { dm, room: this.#allowance.room(dm.account.id) } : { dm, limit };
  }

  async #connect(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => socket.destroy());
    this.#connections.add(socket);
    socket.once('close', () => this.#connections.delete(socket));
    const client = this.#clientOf(request);
    const refused = this.#clients.enter(client, Date.now());
    if (refused !== null) {
      this.#database.accounts.recordLimit(client);
      return refuseUpgrade(socket, refused);
    }
    socket.once('close', () => this.#clients.leave(client));
    const admitted = await this.#admit(request);
    if (socket.destroyed) return;
    if (typeof admitted === 'number') return refuseUpgrade(socket, admitted);
    const { slug, who: signedIn } = admitted;
    const dm = admitted.as === 'dm' ? admitted.who : null;
    if (dm) {
      // It may have been closed while it was read; from here on, closing it ends this too.
      if (!this.#database.accounts.stillOpen(dm.session)) return refuseUpgrade(socket, 401);
      this.#dms.set(socket, { slug, dm });
      socket.once('close', () => this.#dms.delete(socket));
    }
    let hold;
    try {
      hold = await this.#campaigns.hold(slug, { asDm: dm !== null });
    } catch (error) {
      if (!(error instanceof CampaignRefused)) console.error(error);
      else if (error.cause) console.error(`campaign ${slug}:`, error.cause);
      return refuseUpgrade(socket, error instanceof CampaignRefused ? 503 : 500);
    }
    const who = signedIn && { account: signedIn.account.id, session: signedIn.session, client, campaign: slug };
    const record = (action: 'openCampaign' | 'leaveCampaign'): void => {
      if (who && dm) this.#database.accounts.record({ ...who, action });
    };
    const connection = randomBytes(SLUG_BYTES).toString('hex');
    if (who) this.#known.set(connection, who);
    this.#holds.set(connection, hold);
    try {
      if (socket.destroyed) return;
      record('openCampaign');
      const person = signedIn && !dm ? this.#knownPlayer(slug, signedIn) : null;
      await forwardUpgrade(request, socket, head, hold.socket, dm ? DM_PATH : TABLE_PATH, { connection, person });
      record('leaveCampaign');
    } finally {
      this.#holds.delete(connection);
      hold.release();
      setTimeout(() => this.#known.delete(connection), REMEMBERED_MS).unref();
    }
  }

  /** The player whose new devices enter by themselves, when this account is one and the DM lets them. */
  #knownPlayer(slug: string, { session, account }: SignedIn): string | null {
    const { accounts, players } = this.#database;
    return this.#database.admitsKnown(slug) && accounts.stillOpen(session) ? (players.of(slug, account.id)?.person ?? null) : null;
  }
}
