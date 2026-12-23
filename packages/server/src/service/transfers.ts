// The files a DM sends to a campaign and takes from it, passed on to its process: who may, how big, how many at once.
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { BACKUP_FILE_MAX, PACK_FILE_MAX } from '../bridge.ts';
import { DM_PATH, SECURITY_HEADERS } from '../http.ts';
import type { SignedIn } from './accounts.ts';
import { FILE_NAME_HEADER } from './campaign-files.ts';
import { CampaignRefused, type Hold } from './campaigns.ts';

export interface TransferLimits {
  /** Files on their way at once, or being checked; one at a time for each account. */
  readonly transfers: number
  /** How long one may take in all. */
  readonly transferMs: number
}

export interface TransferOptions {
  readonly limits: TransferLimits
  /** Whose request it is when they are a DM of the campaign, or the status that refuses it. */
  readonly admit: (request: IncomingMessage, slug: string) => Promise<SignedIn | number>
  readonly hold: (slug: string) => Promise<Hold>
  /** A backup went out whole. */
  readonly taken: (request: IncomingMessage, dm: SignedIn, slug: string) => void
}

/** The address of a file of a campaign. */
const CAMPAIGN_FILE = new RegExp(`^/c/([^/]+)${DM_PATH}/(pack|backup)$`);
const LARGEST: Readonly<Record<string, number>> = { pack: PACK_FILE_MAX, backup: BACKUP_FILE_MAX };
/** All that goes through: the session is the service's own affair. */
const HEADERS = ['content-type', 'content-length', 'content-disposition', 'cache-control', FILE_NAME_HEADER, ...Object.keys(SECURITY_HEADERS).map((name) => name.toLowerCase())];

const kept = (headers: IncomingMessage['headers']): Record<string, string | string[]> =>
  Object.fromEntries(HEADERS.flatMap((name) => (headers[name] === undefined ? [] : [[name, headers[name]]])));

export class Transfers {
  readonly #options: TransferOptions;
  /** The accounts with a file on its way. */
  readonly #busy = new Set<string>();

  constructor(options: TransferOptions) {
    this.#options = options;
  }

  /** The campaign and the file a request is about, or null when it is about none. */
  static read(pathname: string): { readonly slug: string, readonly file: string } | null {
    const [, slug, file] = CAMPAIGN_FILE.exec(pathname) ?? [];
    return slug !== undefined && file !== undefined ? { slug, file } : null;
  }

  async answer(request: IncomingMessage, response: ServerResponse, { slug, file }: { readonly slug: string, readonly file: string }): Promise<void> {
    const refuse = (status: number, error: string): void => {
      // What is left of a file refused is not waited for.
      if (!request.complete) response.setHeader('Connection', 'close');
      response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error }));
    };
    const sends = request.method === 'POST';
    if (!sends && !(request.method === 'GET' && file === 'backup')) return refuse(405, 'method');
    const dm = await this.#options.admit(request, slug);
    if (typeof dm === 'number') return refuse(dm, dm === 401 ? 'signedOut' : 'refused');
    if (sends) {
      // Said before it comes, and held to by the parser: nothing longer is read.
      const { 'content-length': length } = request.headers;
      if (length === undefined) return refuse(411, 'length');
      if (Number(length) > (LARGEST[file] ?? 0)) return refuse(413, 'tooBig');
    }
    const account = dm.account.id;
    if (this.#busy.has(account)) return refuse(429, 'busy');
    if (this.#busy.size >= this.#options.limits.transfers) return refuse(503, 'busy');
    this.#busy.add(account);
    let hold: Hold | null = null;
    try {
      hold = await this.#options.hold(slug);
      if (response.destroyed) return;
      const whole = await this.#pass(request, response, hold.socket, `${DM_PATH}/${file}`);
      if (whole && !sends) this.#options.taken(request, dm, slug);
    } catch (error) {
      if (error instanceof CampaignRefused) {
        if (error.cause) console.error(`campaign ${slug}:`, error.cause);
        return refuse(503, error.refusal);
      }
      console.error(error);
      if (response.headersSent) response.destroy();
      else refuse(500, 'failed');
    } finally {
      hold?.release();
      this.#busy.delete(account);
    }
  }

  /** Passes the request on to `path` at the local socket `to`. Resolves when it is over: whether what was asked for went out whole. */
  #pass(request: IncomingMessage, response: ServerResponse, to: string, path: string): Promise<boolean> {
    return new Promise((done) => {
      const upstream = httpRequest({ socketPath: to, path, method: request.method ?? 'GET', headers: kept(request.headers), agent: false });
      const late = setTimeout(() => response.destroy(), this.#options.limits.transferMs);
      response.once('close', () => {
        clearTimeout(late);
        // What the campaign was doing for who left is given up.
        upstream.destroy();
        done(response.writableFinished && response.statusCode === 200);
      });
      upstream.on('error', () => {
        if (response.headersSent || response.destroyed) response.destroy();
        else response.writeHead(502, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', Connection: 'close' }).end('{"error":"failed"}');
      });
      upstream.once('response', (answer) => {
        answer.on('error', () => response.destroy());
        response.writeHead(answer.statusCode ?? 502, kept(answer.headers));
        answer.pipe(response);
      });
      request.pipe(upstream);
    });
  }
}
