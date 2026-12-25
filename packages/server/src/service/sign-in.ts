// Signing in: an email with a code and a link, and the session either of them opens. Better Auth makes and checks both,
// called from here alone: its own addresses are not served, so its limits do not run, and those here take their place.
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { NodeSqliteDialect } from '@better-auth/kysely-adapter/node-sqlite-dialect';
import { betterAuth } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import { emailOTP, magicLink } from 'better-auth/plugins';
import { SESSION_MAX_MS, type Accounts, type SignedIn } from './accounts.ts';
import { Statements } from './statements.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long the code and the link of an email are good for. */
export const SIGN_IN_MS = 10 * MINUTE_MS;
/** The same of the operator's link, which is sent by hand. */
export const OPERATOR_LINK_MS = DAY_MS;
/** Emails one client may ask for one address in an hour, */
export const ASKED_PER_HOUR = 5;
/** and all the clients together: enough for the owner after a stranger has asked all it may. */
export const ASKED_PER_HOUR_BY_ALL = 15;
/**
 * Emails asked for one address in a day, past which a client its account never signed in from may ask for few: a stranger
 * does not use up those of the whole service on it,
 */
export const ASKED_PER_DAY_BY_ALL = 20;
/** and these are how many each client then has in the day for that address: its owner may be somewhere new. */
export const ASKED_PER_DAY_PAST_ALL = 2;
/** Emails one client may ask for in a day, whatever the addresses: a part of those of the whole service. */
export const ASKED_PER_DAY = 30;
/** Wrong codes an address takes in a day, whoever types them: past them only the link signs in. */
export const WRONG_PER_DAY = 10;

/** `__Host-`: the browser takes it only over HTTPS, for this host alone and every path of it. */
export const SESSION_COOKIE = '__Host-twentide';
const COOKIE_ATTRIBUTES = { path: '/', secure: true, httpOnly: true, sameSite: 'strict' } as const;

const REQUEST_BYTES = 32;
const DEVICE_MAX = 200;
const SERVER_ERROR = 500;

/** Who gets an account by signing in: only those the operator invited, or anybody. */
export type Registration = 'invite' | 'open';

/** What an email to sign in carries. */
export interface SignInSecrets {
  readonly email: string
  readonly code: string
  readonly link: string
}

/** A new session, and the `Set-Cookie` that gives it to the browser. */
export interface Entered extends SignedIn {
  readonly cookie: string
}

export interface SignInOptions {
  /** The service's own address. */
  readonly origin: string
  /** What signs the sessions' cookies: kept outside the data, or a copy of the data would open them. */
  readonly secret: string
  readonly registration: Registration
  /** Emails the whole service may send in a day. */
  readonly emailsPerDay: number
}

interface SignInRow {
  readonly id: number
  readonly email: string
}

const hash = (text: string): string => createHash('sha256').update(text).digest('base64url');

function makeAuth(db: DatabaseSync, { origin, secret, registration }: SignInOptions, linkMs: number) {
  const disableSignUp = registration === 'invite';
  return betterAuth({
    // No transactions of its own: they would stay open while others use this connection.
    database: { dialect: new NodeSqliteDialect({ database: db }), type: 'sqlite', transaction: false },
    baseURL: origin,
    secret,
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    logger: { level: 'error' },
    user: { modelName: 'accounts' },
    account: { modelName: 'credentials' },
    verification: { modelName: 'verifications' },
    // The end is fixed at the start; the one for lack of use is ours (accounts.ts).
    session: { modelName: 'sessions', expiresIn: SESSION_MAX_MS / 1000, disableSessionRefresh: true },
    advanced: { useSecureCookies: false, cookies: { session_token: { name: SESSION_COOKIE, attributes: COOKIE_ATTRIBUTES } } },
    plugins: [
      emailOTP({
        // Not hashed: six digits are found at once from their hash.
        storeOTP: 'encrypted',
        expiresIn: SIGN_IN_MS / 1000,
        disableSignUp,
        sendVerificationOTP: async () => {
          throw new Error('the code goes out with the link');
        },
      }),
      magicLink({
        storeToken: 'hashed',
        expiresIn: linkMs / 1000,
        disableSignUp,
        sendMagicLink: ({ token, metadata }) => (metadata as { readonly made: (token: string) => void }).made(token),
      }),
    ],
  });
}
type Auth = ReturnType<typeof makeAuth>;

/** The options as Better Auth reads them, to compare its tables with ours. */
export const authOptions = (db: DatabaseSync, options: SignInOptions): Auth['options'] => makeAuth(db, options, SIGN_IN_MS).options;

async function makeLink(auth: Auth, email: string): Promise<string> {
  let link = '';
  await auth.api.signInMagicLink({ body: { email, metadata: { made: (token: string) => void (link = token) } }, headers: new Headers() });
  if (link === '') throw new Error('the link was not made');
  return link;
}

/** What `work` gives, or null when Better Auth refuses: a link it does not take is a redirect to an error page. */
async function unlessRefused<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (isAPIError(error) && error.statusCode < SERVER_ERROR) return null;
    throw error;
  }
}

export class SignIns {
  readonly #db: DatabaseSync;
  readonly #sql: Statements;
  readonly #accounts: Accounts;
  readonly #options: SignInOptions;
  readonly #auth: Auth;
  /** The last work on the secrets of each address. */
  readonly #turns = new Map<string, Promise<unknown>>();
  #purged = 0;
  /** When it was last said that the emails of the day are used up. */
  #saidUsedUp = -Infinity;

  constructor(db: DatabaseSync, accounts: Accounts, options: SignInOptions) {
    this.#db = db;
    this.#sql = new Statements(db);
    this.#accounts = accounts;
    this.#options = options;
    this.#auth = makeAuth(db, options, SIGN_IN_MS);
  }

  /**
   * A request to sign in: `request` goes back to the browser that asked, whose code it is; `mail` to the address, or
   * to nobody when it may not have an account. The browser must not be told which. Null: too many were asked for.
   */
  async start(email: string, client: string): Promise<{ readonly request: string, readonly mail: SignInSecrets | null } | null> {
    const now = Date.now();
    this.purge(now);
    if (!this.#mayAsk(email, client, now)) return null;
    const request = randomBytes(REQUEST_BYTES).toString('base64url');
    const invited = this.#options.registration === 'open' || this.#accounts.find(email) !== null;
    // Written before anything is waited for: requests made together count, and their codes are made in this order.
    this.#sql.run('INSERT INTO sign_ins (request, email, client, created, mailed) VALUES (?, ?, ?, ?, ?)', hash(request), email, client, now, Number(invited));
    const mail = await this.#inTurn(email, async () => ({
      email,
      code: await this.#auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } }),
      link: await makeLink(this.#auth, email),
    }));
    return { request, mail: invited ? mail : null };
  }

  /** A link to sign in given by the operator, who is not held to the limits. */
  operatorLink(email: string): Promise<string> {
    this.#accounts.invite(email);
    return makeLink(makeAuth(this.#db, this.#options, OPERATOR_LINK_MS), email);
  }

  /** Signs in the browser that asked, with the code of the email. */
  async withCode(request: string, code: string, device: string): Promise<Entered | null> {
    const found = this.#sql.get('SELECT id, email FROM sign_ins WHERE request = ? AND created > ?', hash(request), Date.now() - SIGN_IN_MS) as SignInRow | undefined;
    return found ? this.#inTurn(found.email, () => this.#tryCode(found, code, device)) : null;
  }

  async #tryCode({ id, email }: SignInRow, code: string, device: string): Promise<Entered | null> {
    const { last } = this.#sql.get('SELECT MAX(id) AS last FROM sign_ins WHERE email = ?', email) as { last: number };
    // A later request replaced the code: the attempt cannot succeed, and is not one of those the new code takes.
    if (id !== last) return null;
    const { wrong } = this.#sql.get('SELECT COALESCE(SUM(wrong), 0) AS wrong FROM sign_ins WHERE email = ? AND created > ?', email, Date.now() - DAY_MS) as { wrong: number };
    if (wrong >= WRONG_PER_DAY) return null;
    const answer = await unlessRefused(this.#auth.api.signInEmailOTP({ body: { email, otp: code }, headers: headersOf({ device }), returnHeaders: true }));
    if (answer) return this.#entered(answer.response.token, answer.headers);
    this.#sql.run('UPDATE sign_ins SET wrong = wrong + 1 WHERE id = ?', id);
    return null;
  }

  /** The account that asked with `request`, for the record of access; null when there is none. */
  askedBy(request: string): string | null {
    return (this.#sql.get('SELECT a.id FROM sign_ins s JOIN accounts a ON a.email = s.email WHERE s.request = ?', hash(request))?.['id'] as string | undefined) ?? null;
  }

  /** The address a link signs in, or null when it is over. The link stays good. */
  whose(link: string): string | null {
    const found = this.#sql.get("SELECT json_extract(value, '$.email') AS email FROM verifications WHERE identifier = ? AND expiresAt > ?", `magic-link:${hash(link)}`, new Date().toISOString());
    return (found?.['email'] as string | undefined) ?? null;
  }

  /** Signs in the browser that opened the link of the email. */
  async withLink(link: string, device: string): Promise<Entered | null> {
    const answer = await unlessRefused(this.#auth.api.magicLinkVerify({ query: { token: link }, headers: headersOf({ device }), returnHeaders: true }));
    return answer ? this.#entered(answer.response.token, answer.headers) : null;
  }

  /** Whose session a request's `Cookie` carries, or null when there is none or it is over. */
  async signedIn(cookie: string | undefined): Promise<SignedIn | null> {
    if (cookie === undefined) return null;
    const found = await this.#auth.api.getSession({ headers: headersOf({ cookie }) });
    if (!found || !this.#accounts.stillOpen(found.session.id)) return null;
    return { session: found.session.id, account: { id: found.user.id, email: found.user.email } };
  }

  /** The session just made. What else was sent to its address signs nobody in any more. */
  #entered(token: string, headers: Headers): Entered {
    const { id, account, email } = this.#sql.get('SELECT s.id, s.userId AS account, a.email FROM sessions s JOIN accounts a ON a.id = s.userId WHERE s.token = ?', token) as { id: string, account: string, email: string };
    this.#accounts.voidSecrets(email);
    const cookie = headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (cookie === undefined) throw new Error('the session has no cookie');
    return { session: id, account: { id: account, email }, cookie };
  }

  #mayAsk(email: string, client: string, now: number): boolean {
    const [hour, day] = [now - HOUR_MS, now - DAY_MS];
    const count = (where: string, ...values: (string | number)[]): number => Number(this.#sql.get(`SELECT COUNT(*) AS asked FROM sign_ins WHERE ${where}`, ...values)?.['asked']);
    return (
      count('email = ? AND client = ? AND created > ?', email, client, hour) < ASKED_PER_HOUR &&
      count('email = ? AND created > ?', email, hour) < ASKED_PER_HOUR_BY_ALL &&
      count('client = ? AND created > ?', client, day) < ASKED_PER_DAY &&
      (count('email = ? AND created > ?', email, day) < ASKED_PER_DAY_BY_ALL ||
        this.#accounts.hasSignedInFrom(email, client) ||
        count('email = ? AND client = ? AND created > ?', email, client, day) < ASKED_PER_DAY_PAST_ALL) &&
      (count('mailed = 1 AND created > ?', day) < this.#options.emailsPerDay || this.#usedUp(now))
    );
  }

  /** Nobody can ask for an email until some of the last day are older: whoever runs the service is told, once a day. */
  #usedUp(now: number): false {
    if (now - this.#saidUsedUp >= DAY_MS) {
      this.#saidUsedUp = now;
      console.error(`the emails of the day are used up (${this.#options.emailsPerDay}): nobody is sent one to sign in for now`);
    }
    return false;
  }

  /** One at a time for each address, in the order asked: a wrong code takes the right one away while it is checked. */
  async #inTurn<T>(email: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.#turns.get(email) ?? Promise.resolve()).then(work, work);
    this.#turns.set(email, turn);
    try {
      return await turn;
    } finally {
      if (this.#turns.get(email) === turn) this.#turns.delete(email);
    }
  }

  /** Forgets, at most once an hour, the requests no limit counts any more, and the codes and links that are over. */
  purge(now = Date.now()): void {
    if (now - this.#purged < HOUR_MS) return;
    this.#purged = now;
    this.#sql.run('DELETE FROM sign_ins WHERE created <= ?', now - DAY_MS);
    this.#sql.run('DELETE FROM verifications WHERE expiresAt <= ?', new Date(now).toISOString());
  }
}

function headersOf({ cookie, device }: { readonly cookie?: string, readonly device?: string }): Headers {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('cookie', cookie);
  if (device !== undefined) headers.set('user-agent', device.slice(0, DEVICE_MAX));
  return headers;
}
