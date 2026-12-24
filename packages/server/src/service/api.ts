// What a page asks the service over HTTP, under /api/: signing in, the account and its sessions, new campaigns.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cleanName } from '../desk-helpers.ts';
import { SECURITY_HEADERS } from '../http.ts';
import { DELETION_WAIT_MS, readEmail, type SignedIn } from './accounts.ts';
import { CampaignRefused } from './campaigns.ts';
import type { PlanUse } from './allowance.ts';
import type { Maker, ServiceDatabase } from './database.ts';
import { NoSuchImport } from './imports.ts';
import { mailFailure, type DeletionMailer, type Language, type Mailer } from './mail.ts';
import type { NewCampaign } from './messages.ts';
import { PlanRefused } from './plans.ts';
import { SESSION_COOKIE, type Entered, type SignIns } from './sign-in.ts';

export const API_PATH = '/api/';
const DAY_MS = 24 * 60 * 60_000;
/** The app's page of the account. */
export const ACCOUNT_PAGE = '/account';
const BODY_MAX = 16 * 1024;
const OPERATION = /^[\w-]{22}$/;

/** A campaign made for a request; `again`: the request had already made it. */
export interface Made {
  readonly slug: string
  readonly again: boolean
}

export interface ApiOptions {
  readonly database: ServiceDatabase
  readonly signIns: SignIns
  /** The service's own address: what changes something must come from a page of it. */
  readonly origin: string
  readonly mailer: Mailer
  readonly mailDeletion: DeletionMailer
  /** Who asks, as the limits count them. */
  readonly clientOf: (request: IncomingMessage) => string
  /** Counts one more attempt of this client to sign in; false when it made too many. */
  readonly mayTry: (client: string) => boolean
  /** Counts one more change asked for by this account; false when it asked for too many. */
  readonly mayChange: (account: string) => boolean
  readonly create: (input: NewCampaign, maker: Maker) => Promise<Made>
  /** Makes a campaign from a backup the account sent. */
  readonly importBackup: (backup: string, maker: Maker) => Promise<Made>
  /** The invitation to a campaign the account plays in, and its player's name; null when it plays in none of that address. */
  readonly invitation: (slug: string, account: string) => Promise<{ readonly invitation: string, readonly name: string } | null>
  /** What the account has of what its plan gives. */
  readonly planUse: (account: string) => PlanUse
  /** Deletes what is due by now; resolves once it is gone. */
  readonly deleteDue: () => Promise<void>
  /** Whether the campaign would not open now, since the others of its account are in use. */
  readonly isCrowdedOut: (slug: string) => boolean
  /** The session is over: what it holds open must end. */
  readonly closed: (session: string) => void
}

/** An answer other than the one asked for: the status, and a word for the page. */
class Refused extends Error {
  readonly status: number;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

/** Never refused for asking too much: whoever finds a stranger in the account must be able to put them out. */
const ALWAYS: ReadonlySet<string> = new Set(['sign-out', 'sessions/close']);

interface Call {
  readonly body: Readonly<Record<string, unknown>>
  readonly client: string
  readonly device: string
  readonly setCookie: (cookie: string) => void
  /** Who asks; refuses who is not signed in, or changes too much. */
  readonly signedIn: () => Promise<SignedIn>
  /** Whose session the browser already has, if any. */
  readonly current: () => Promise<SignedIn | null>
}

const NO_COOKIE = `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`;

async function readBody(request: IncomingMessage): Promise<Readonly<Record<string, unknown>>> {
  if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') throw new Refused(415, 'json');
  const parts: Buffer[] = [];
  let size = 0;
  // Not destroyed by an early end: the refusal must still go out.
  for await (const part of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > BODY_MAX) throw new Refused(413, 'tooBig');
    parts.push(part);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new Refused(400, 'json');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Refused(400, 'json');
  return body as Record<string, unknown>;
}

function readText(body: Readonly<Record<string, unknown>>, name: string): string {
  const value = body[name];
  if (typeof value !== 'string') throw new Refused(400, name);
  return value;
}

/** The language of the page; an older page does not say it. */
const readLanguage = (body: Readonly<Record<string, unknown>>): Language => (body['language'] === 'it' ? 'it' : 'en');

function readName(body: Readonly<Record<string, unknown>>, field: string): string {
  try {
    return cleanName(body[field], field);
  } catch {
    throw new Refused(400, field);
  }
}

/** What to answer when a campaign cannot be reached. */
function unavailable(error: unknown): unknown {
  if (!(error instanceof CampaignRefused)) return error;
  if (error.cause) console.error('a campaign was not opened:', error.cause);
  return new Refused(503, error.refusal);
}

export class Api {
  readonly #options: ApiOptions;
  readonly #calls: Readonly<Record<string, (call: Call) => unknown>> = {
    'GET account': (call) => this.#account(call),
    'POST account/delete': (call) => this.#askDeletion(call),
    'POST account/keep': (call) => this.#keepAccount(call),
    'POST sign-in': (call) => this.#signIn(call),
    'POST sign-in/code': (call) => this.#enter(call, (asked) => this.#withCode(asked)),
    'POST sign-in/link': (call) => this.#enter(call, ({ body, device }) => this.#options.signIns.withLink(readText(body, 'token'), device)),
    'POST sign-in/link/whose': (call) => this.#whose(call),
    'POST sign-out': (call) => this.#signOut(call),
    'POST sessions/close': (call) => this.#closeSessions(call),
    'POST campaigns': (call) => this.#create(call),
    'POST campaigns/import': (call) => this.#import(call),
    'POST campaigns/invitation': (call) => this.#invitation(call),
    'POST campaigns/unlink': (call) => this.#link(call, 'unlink'),
    'POST campaigns/relink': (call) => this.#link(call, 'relink'),
    'POST campaigns/delete': (call) => this.#deleteCampaign(call),
    'POST campaigns/keep': (call) => this.#keepCampaign(call),
    'POST campaigns/admit-known': (call) => this.#admitKnown(call),
  };

  constructor(options: ApiOptions) {
    this.#options = options;
  }

  async answer(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    const reply = (status: number, value: unknown): void => {
      response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
    };
    try {
      const { method = '' } = request;
      const call = Object.hasOwn(this.#calls, `${method} ${path}`) ? this.#calls[`${method} ${path}`] : undefined;
      if (!call) throw new Refused(404, 'notFound');
      if (method !== 'GET' && request.headers.origin !== this.#options.origin) throw new Refused(403, 'origin');
      reply(200, (await call(await this.#read(request, response, method !== 'GET' && !ALWAYS.has(path)))) ?? {});
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error);
      // What is left of a body too long is not waited for.
      if (!request.complete) response.setHeader('Connection', 'close');
      reply(error instanceof Refused ? error.status : 500, { error: error instanceof Refused ? error.message : 'failed' });
    }
  }

  async #read(request: IncomingMessage, response: ServerResponse, counted: boolean): Promise<Call> {
    const client = this.#options.clientOf(request);
    return {
      body: request.method === 'GET' ? {} : await readBody(request),
      client,
      device: request.headers['user-agent'] ?? '',
      setCookie: (cookie) => void response.setHeader('Set-Cookie', cookie),
      current: () => this.#options.signIns.signedIn(request.headers.cookie),
      signedIn: async () => {
        const found = await this.#options.signIns.signedIn(request.headers.cookie);
        if (!found) throw new Refused(401, 'signedOut');
        if (counted && !this.#options.mayChange(found.account.id)) this.#limit(client);
        return found;
      },
    };
  }

  /** Answers the same whether or not the address may have an account. */
  async #signIn({ body, client }: Call): Promise<unknown> {
    const { signIns, origin } = this.#options;
    const email = readEmail(body['email']);
    if (email === null) throw new Refused(400, 'email');
    this.#try(client);
    const started = await signIns.start(email, client);
    if (!started) this.#limit(client);
    const { request, mail } = started;
    // Not waited for: how long it takes would tell whether there is an account.
    if (mail) void this.#send({ ...mail, link: signInLink(origin, mail.link), language: readLanguage(body) }, client);
    return { request };
  }

  /** Never throws: whoever asked was answered, and an email that does not go is for who runs the service. */
  async #send(mail: Parameters<Mailer>[0], client: string): Promise<void> {
    const { mailer, database: { accounts } } = this.#options;
    await this.#mail(() => mailer(mail), client, () => accounts.find(mail.email)?.id ?? null);
  }

  /** Never throws, as above. */
  async #mail(send: () => Promise<void>, client: string, accountOf: () => string | null): Promise<void> {
    const { accounts } = this.#options.database;
    try {
      await send();
    } catch (error) {
      console.error('an email was not sent:', error);
      try {
        accounts.record({ action: 'mailFailed', account: accountOf(), session: null, client, detail: mailFailure(error) });
      } catch (unwritten) {
        console.error('nor was it written down:', unwritten);
      }
    }
  }

  async #withCode({ body, device, client }: Call): Promise<Entered | null> {
    const { signIns, database } = this.#options;
    const request = readText(body, 'request');
    const found = await signIns.withCode(request, readText(body, 'code'), device);
    if (!found) database.accounts.record({ action: 'wrongCode', account: signIns.askedBy(request), session: null, client });
    return found;
  }

  /** Whose account a link opens, for the page that asks to confirm it. */
  #whose({ body, client }: Call): unknown {
    this.#try(client);
    const email = this.#options.signIns.whose(readText(body, 'token'));
    if (email === null) throw new Refused(401, 'wrong');
    return { email };
  }

  async #enter(call: Call, enter: (call: Call) => Promise<Entered | null>): Promise<unknown> {
    this.#try(call.client);
    const before = await call.current();
    const found = await enter(call);
    if (!found) throw new Refused(401, 'wrong');
    this.#options.database.accounts.record({ action: 'signIn', account: found.account.id, session: found.session, client: call.client });
    call.setCookie(found.cookie);
    if (before) this.#replace(before, call.client);
    return { email: found.account.email };
  }

  /** A browser has one session: the new cookie takes the place of the old one, whose session nobody could use again. */
  #replace({ session, account }: SignedIn, client: string): void {
    if (this.#close(account.id, session)) this.#options.database.accounts.record({ action: 'closeSession', account: account.id, session, client, detail: 'replaced' });
  }

  async #account({ signedIn }: Call): Promise<unknown> {
    const { session, account } = await signedIn();
    const { database } = this.#options;
    return {
      email: account.email,
      campaigns: database.campaignsOf(account.id).map((c) => ({ ...c, crowdedOut: this.#options.isCrowdedOut(c.slug) })),
      playing: database.players.campaignsOf(account.id),
      unlinked: database.players.unlinkedFrom(account.id),
      plan: this.#planOf(account.id),
      deletion: database.accounts.deletionOf(account.id),
      sessions: database.accounts.sessions(account.id).map((s) => ({ ...s, current: s.id === session })),
    };
  }

  /** For the page: the limits, and what is used of them. */
  #planOf(account: string): unknown {
    const { plan: { campaigns, players, space, until }, lapsed, ...used } = this.#options.planUse(account);
    return { campaigns: { used: used.campaigns, max: campaigns }, players, space: { used: used.space, max: space }, until, lapsed };
  }

  /**
   * The account goes later, and until then it can be kept. The page sends the address as it was typed. An email says it
   * too, since whoever asks may only have found the browser open: once a day at most, however many times it is asked.
   */
  async #askDeletion({ body, signedIn, client }: Call): Promise<unknown> {
    const { session, account } = await signedIn();
    const { database: { accounts }, mailDeletion, origin } = this.#options;
    if (readEmail(body['email']) !== account.email) throw new Refused(400, 'email');
    const waiting = accounts.deletionOf(account.id);
    if (waiting !== null) return { due: waiting };
    const now = Date.now();
    const told = accounts.events({ account: account.id, action: 'askDeletion', since: now - DAY_MS }).length > 0;
    const due = accounts.askDeletion(account.id, now + DELETION_WAIT_MS, readLanguage(body));
    accounts.record({ action: 'askDeletion', account: account.id, session, client, detail: `due=${new Date(due).toISOString()}` });
    if (!told) void this.#mail(() => mailDeletion({ email: account.email, due, page: `${origin}${ACCOUNT_PAGE}`, language: readLanguage(body), reminder: false }), client, () => account.id);
    return { due };
  }

  async #keepAccount({ signedIn, client }: Call): Promise<void> {
    const { session, account } = await signedIn();
    const { accounts } = this.#options.database;
    if (accounts.keep(account.id)) accounts.record({ action: 'keepAccount', account: account.id, session, client });
  }

  async #signOut({ signedIn, client, setCookie }: Call): Promise<void> {
    const { session, account } = await signedIn();
    this.#close(account.id, session);
    this.#options.database.accounts.record({ action: 'signOut', account: account.id, session, client });
    setCookie(NO_COOKIE);
  }

  /** One session of the account, or all but the one that asks. */
  async #closeSessions({ body, signedIn, client }: Call): Promise<void> {
    const { session, account } = await signedIn();
    const { accounts } = this.#options.database;
    const ids = body['others'] === true ? accounts.sessions(account.id).map((s) => s.id).filter((id) => id !== session) : [readText(body, 'session')];
    for (const id of ids) {
      if (!this.#close(account.id, id)) throw new Refused(404, 'session');
      accounts.record({ action: 'closeSession', account: account.id, session: id, client });
    }
  }

  #close(account: string, session: string): boolean {
    const found = this.#options.database.accounts.closeSession(account, session);
    if (found) this.#options.closed(session);
    return found;
  }

  #create(call: Call): Promise<unknown> {
    const input = { name: readName(call.body, 'name'), dmName: readName(call.body, 'dmName') };
    return this.#make(call, 'createCampaign', (maker) => this.#options.create(input, maker));
  }

  #import(call: Call): Promise<unknown> {
    const backup = readText(call.body, 'backup');
    return this.#make(call, 'importCampaign', (maker) => this.#options.importBackup(backup, maker));
  }

  async #make({ body, signedIn, client }: Call, action: 'createCampaign' | 'importCampaign', make: (maker: Maker) => Promise<Made>): Promise<unknown> {
    const { session, account } = await signedIn();
    const operation = readText(body, 'operation');
    if (!OPERATION.test(operation)) throw new Refused(400, 'operation');
    try {
      const { slug, again } = await make({ account: account.id, operation });
      if (!again) this.#options.database.accounts.record({ action, account: account.id, session, client, campaign: slug });
      return { slug };
    } catch (error) {
      if (error instanceof PlanRefused) {
        this.#options.database.accounts.recordRefused({ account: account.id, session, client, detail: `${action}: ${error.limit}` });
        throw new Refused(403, error.limit);
      }
      if (error instanceof NoSuchImport) throw new Refused(409, 'backup');
      throw unavailable(error);
    }
  }

  /** The way in to a campaign the account plays in, for a browser that never had its link. */
  async #invitation({ body, signedIn }: Call): Promise<unknown> {
    const { account } = await signedIn();
    const slug = readText(body, 'campaign');
    let found;
    try {
      found = await this.#options.invitation(slug, account.id);
    } catch (error) {
      throw unavailable(error);
    }
    if (!found) throw new Refused(404, 'campaign');
    return found;
  }

  /** Takes the account off the player it is in a campaign, or lets it be tied again. The devices already in stay: they are the campaign's. */
  async #link({ body, signedIn, client }: Call, change: 'unlink' | 'relink'): Promise<void> {
    const { session, account } = await signedIn();
    const { accounts, players } = this.#options.database;
    const slug = readText(body, 'campaign');
    if (!players[change](slug, account.id)) throw new Refused(404, 'campaign');
    accounts.record({ action: `${change}Campaign`, account: account.id, session, client, campaign: slug });
  }

  /** The DM says whether a new device of a player's account enters by itself. */
  async #admitKnown({ body, signedIn, client }: Call): Promise<void> {
    const { session, account } = await signedIn();
    const { database } = this.#options;
    const { admit } = body;
    if (typeof admit !== 'boolean') throw new Refused(400, 'admit');
    const slug = this.#ofDm(body, account.id);
    database.admitKnown(slug, admit);
    database.accounts.record({ action: admit ? 'admitKnown' : 'askKnown', account: account.id, session, client, campaign: slug });
  }

  /** The campaign goes later, and until then it can be kept. Once it waits, its DM may have it go at once with `now`. */
  async #deleteCampaign({ body, signedIn, client }: Call): Promise<void> {
    const { session, account } = await signedIn();
    const { database, deleteDue } = this.#options;
    const slug = this.#ofDm(body, account.id);
    const waiting = database.deletionOf(slug) !== null;
    const now = body['now'] === true;
    if (now && !waiting) throw new Refused(409, 'notWaiting');
    if (!now && waiting) return;
    const due = now ? Date.now() : Date.now() + DELETION_WAIT_MS;
    database.askDeletion(slug, due);
    database.accounts.record({ action: 'askCampaignDeletion', account: account.id, session, client, campaign: slug, detail: `due=${new Date(due).toISOString()}` });
    if (now) await deleteDue();
  }

  async #keepCampaign({ body, signedIn, client }: Call): Promise<void> {
    const { session, account } = await signedIn();
    const { database } = this.#options;
    const slug = this.#ofDm(body, account.id);
    if (database.keepCampaign(slug)) database.accounts.record({ action: 'keepCampaign', account: account.id, session, client, campaign: slug });
  }

  /** The campaign a request names, whose DM must be `account`. */
  #ofDm(body: Call['body'], account: string): string {
    const slug = readText(body, 'campaign');
    if (!this.#options.database.accounts.isDm(slug, account)) throw new Refused(404, 'campaign');
    return slug;
  }

  #try(client: string): void {
    if (!this.#options.mayTry(client)) this.#limit(client);
  }

  #limit(client: string): never {
    this.#options.database.accounts.recordLimit(client);
    throw new Refused(429, 'tooMany');
  }
}

/** The page that asks to confirm, with the token where no server is sent it: a mail program that opens it uses nothing. */
export const signInLink = (origin: string, token: string): string => `${origin}/sign-in#t=${token}`;
