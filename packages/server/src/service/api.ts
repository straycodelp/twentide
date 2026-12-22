// What a page asks the service over HTTP, under /api/: signing in, the account and its sessions, new campaigns.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cleanName } from '../desk-helpers.ts';
import { SECURITY_HEADERS } from '../http.ts';
import { readEmail, SESSION_MAX_MS, type SignedIn, type SignInSecrets } from './accounts.ts';
import { CampaignRefused } from './campaigns.ts';
import type { Maker, ServiceDatabase } from './database.ts';
import type { NewCampaign } from './messages.ts';

export const API_PATH = '/api/';
/** `__Host-`: the browser takes it only over HTTPS, for this host alone and every path of it. */
export const SESSION_COOKIE = '__Host-twentide';
const BODY_MAX = 16 * 1024;
const OPERATION = /^[\w-]{22}$/;

/** Sends the email that signs in. `link` is the address to open. */
export type Mailer = (mail: SignInSecrets) => Promise<void>;

export interface ApiOptions {
  readonly database: ServiceDatabase
  /** The service's own address: what changes something must come from a page of it. */
  readonly origin: string
  readonly mailer: Mailer
  /** Who asks, as the limits count them. */
  readonly clientOf: (request: IncomingMessage) => string
  /** Counts one more attempt of this client to sign in; false when it made too many. */
  readonly mayTry: (client: string) => boolean
  readonly create: (input: NewCampaign, maker: Maker) => Promise<{ readonly slug: string }>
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

interface Call {
  readonly body: Readonly<Record<string, unknown>>
  readonly client: string
  readonly device: string
  readonly cookie: (value: string, maxAge: number) => void
  /** Who asks; refuses who is not signed in. */
  readonly signedIn: () => SignedIn
}

/** The session's token a request carries, or null. */
export function sessionToken(request: IncomingMessage): string | null {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === SESSION_COOKIE && value) return value;
  }
  return null;
}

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

function readName(body: Readonly<Record<string, unknown>>, field: string): string {
  try {
    return cleanName(body[field], field);
  } catch {
    throw new Refused(400, field);
  }
}

export class Api {
  readonly #options: ApiOptions;
  readonly #calls: Readonly<Record<string, (call: Call) => unknown>> = {
    'GET account': (call) => this.#account(call),
    'POST sign-in': (call) => this.#signIn(call),
    'POST sign-in/code': (call) => this.#enter(call, (accounts, { body, device }) => accounts.signInWithCode(readText(body, 'request'), readText(body, 'code'), device)),
    'POST sign-in/link': (call) => this.#enter(call, (accounts, { body, device }) => accounts.signInWithLink(readText(body, 'token'), device)),
    'POST sign-out': (call) => this.#signOut(call),
    'POST sessions/close': (call) => this.#closeSessions(call),
    'POST campaigns': (call) => this.#create(call),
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
      reply(200, (await call(await this.#read(request, response))) ?? {});
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error);
      // What is left of a body too long is not waited for.
      if (!request.complete) response.setHeader('Connection', 'close');
      reply(error instanceof Refused ? error.status : 500, { error: error instanceof Refused ? error.message : 'failed' });
    }
  }

  async #read(request: IncomingMessage, response: ServerResponse): Promise<Call> {
    return {
      body: request.method === 'GET' ? {} : await readBody(request),
      client: this.#options.clientOf(request),
      device: request.headers['user-agent'] ?? '',
      cookie: (value, maxAge) => void response.setHeader('Set-Cookie', `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Strict`),
      signedIn: () => {
        const token = sessionToken(request);
        const found = token === null ? null : this.#options.database.accounts.signedIn(token);
        if (!found) throw new Refused(401, 'signedOut');
        return found;
      },
    };
  }

  /** Answers the same whether or not the address may have an account. */
  #signIn({ body, client }: Call): unknown {
    const { database, mailer, origin } = this.#options;
    const email = readEmail(body['email']);
    if (email === null) throw new Refused(400, 'email');
    this.#try(client);
    const started = database.accounts.startSignIn(email);
    if (!started) throw new Refused(429, 'tooMany');
    const { request, mail } = started;
    // Not waited for: how long it takes would tell whether there is an account.
    if (mail) mailer({ ...mail, link: signInLink(origin, mail.link) }).catch((error: unknown) => console.error('the email to sign in was not sent:', error));
    return { request };
  }

  #enter(call: Call, enter: (accounts: ServiceDatabase['accounts'], call: Call) => (SignedIn & { readonly token: string }) | null): unknown {
    this.#try(call.client);
    const { accounts } = this.#options.database;
    const found = enter(accounts, call);
    if (!found) throw new Refused(401, 'wrong');
    accounts.record({ action: 'signIn', account: found.account.id, session: found.session, client: call.client });
    call.cookie(found.token, SESSION_MAX_MS / 1000);
    return { email: found.account.email };
  }

  #account({ signedIn }: Call): unknown {
    const { session, account } = signedIn();
    const { database } = this.#options;
    return {
      email: account.email,
      campaigns: database.campaignsOf(account.id),
      sessions: database.accounts.sessions(account.id).map((s) => ({ ...s, current: s.id === session })),
    };
  }

  #signOut({ signedIn, client, cookie }: Call): void {
    const { session, account } = signedIn();
    this.#close(account.id, session);
    this.#options.database.accounts.record({ action: 'signOut', account: account.id, session, client });
    cookie('', 0);
  }

  /** One session of the account, or all but the one that asks. */
  #closeSessions({ body, signedIn, client }: Call): void {
    const { session, account } = signedIn();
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

  async #create({ body, signedIn, client }: Call): Promise<unknown> {
    const { session, account } = signedIn();
    const operation = readText(body, 'operation');
    if (!OPERATION.test(operation)) throw new Refused(400, 'operation');
    const input = { name: readName(body, 'name'), dmName: readName(body, 'dmName') };
    try {
      const { slug } = await this.#options.create(input, { account: account.id, operation });
      this.#options.database.accounts.record({ action: 'createCampaign', account: account.id, session, client, campaign: slug });
      return { slug };
    } catch (error) {
      if (!(error instanceof CampaignRefused)) throw error;
      if (error.cause) console.error('a campaign was not made:', error.cause);
      throw new Refused(503, error.refusal);
    }
  }

  #try(client: string): void {
    if (!this.#options.mayTry(client)) throw new Refused(429, 'tooMany');
  }
}

/** The page that asks to confirm, with the token where no server is sent it: a mail program that opens it uses nothing. */
export const signInLink = (origin: string, token: string): string => `${origin}/sign-in#t=${token}`;
