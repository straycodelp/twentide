// The files a DM sends to a campaign and takes from it, passed on to its process: who may, how big, how many at once.
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { BackupError } from '../backup.ts';
import { BACKUP_FILE_MAX, PACK_FILE_MAX, type PickedCampaign } from '../bridge.ts';
import { DM_PATH, SECURITY_HEADERS } from '../http.ts';
import type { SignedIn } from './accounts.ts';
import type { PlanLimit } from './plans.ts';
import { FILE_NAME_HEADER } from './campaign-files.ts';
import { CampaignRefused, type Hold } from './campaigns.ts';
import { TooHeavy } from './check-file.ts';

export interface TransferLimits {
  /** Files on their way at once, or being checked; one at a time for each account. */
  readonly transfers: number
  /** How long one may take in all. */
  readonly transferMs: number
}

/** Who sends or takes a file, and how many bytes their plan lets them send. */
export interface Sender {
  readonly dm: SignedIn
  readonly room: number
}

/** A status, or what in the plan does not allow it. */
export type Refusal = number | (Pick<Sender, 'dm'> & { readonly limit: PlanLimit });

export interface TransferOptions {
  readonly limits: TransferLimits
  /** Whose request it is when they are a DM of the campaign, or what refuses it. */
  readonly admit: (request: IncomingMessage, slug: string) => Promise<Sender | Refusal>
  readonly hold: (slug: string) => Promise<Hold>
  /** The same, for a backup to make a campaign from. */
  readonly admitNew: (request: IncomingMessage) => Promise<Sender | Refusal>
  /** Reads the backup in the request and checks it. `signal`: who sent it left. */
  readonly take: (dm: SignedIn, request: IncomingMessage, signal: AbortSignal) => Promise<PickedCampaign>
  /** A file was not taken: `why` it was not. `slug` is null for one to make a campaign from. */
  readonly refused: (request: IncomingMessage, account: string, slug: string | null, why: string) => void
  /** A backup went out whole. */
  readonly taken: (request: IncomingMessage, dm: SignedIn, slug: string) => void
}

/** Where a backup is sent to make a campaign from. */
export const IMPORT_PATH = '/api/campaigns/backup';
/** The words for who may not ask. */
const REFUSED: Readonly<Record<number, string>> = { 401: 'signedOut' };
/** The address of a file of a campaign. */
const CAMPAIGN_FILE = new RegExp(`^/c/([^/]+)${DM_PATH}/(pack|backup)$`);
const LARGEST: Readonly<Record<string, number>> = { pack: PACK_FILE_MAX, backup: BACKUP_FILE_MAX };
/** All that goes through: the session is the service's own affair. */
const HEADERS = ['content-type', 'content-length', 'content-disposition', 'cache-control', FILE_NAME_HEADER, ...Object.keys(SECURITY_HEADERS).map((name) => name.toLowerCase())];

const kept = (headers: IncomingMessage['headers']): Record<string, string | string[]> =>
  Object.fromEntries(HEADERS.flatMap((name) => (headers[name] === undefined ? [] : [[name, headers[name]]])));

function reply(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
}

function refuse(request: IncomingMessage, response: ServerResponse, status: number, error: string, detail?: string): void {
  // What is left of a file refused is not waited for.
  if (!request.complete) response.setHeader('Connection', 'close');
  reply(response, status, { error, detail });
}

/**
 * Says what in the plan refuses a file. What is left of it is read, up to `largest`: a browser still sending when the
 * connection closes is told nothing.
 */
function refuseByPlan(request: IncomingMessage, response: ServerResponse, limit: PlanLimit, largest: number): void {
  if (!(Number(request.headers['content-length']) <= largest)) return refuse(request, response, 403, limit);
  reply(response, 403, { error: limit });
  request.resume();
}

/** A file asked for or sent. */
interface Asked {
  readonly admit: () => Promise<Sender | Refusal>
  /** The campaign; null for a file to make one from. */
  readonly slug: string | null
  /** What it is, for the record. */
  readonly what: string
  /** Null when none is sent. */
  readonly largest: number | null
}

/** A backup to make a campaign from, for the record. */
const IMPORTED = 'import';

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

  /** Passes a file on to its campaign, or from it. */
  async answer(request: IncomingMessage, response: ServerResponse, { slug, file }: { readonly slug: string, readonly file: string }): Promise<void> {
    const sends = request.method === 'POST';
    if (!sends && !(request.method === 'GET' && file === 'backup')) return refuse(request, response, 405, 'method');
    const { admit, hold, taken } = this.#options;
    await this.#one(request, response, { admit: () => admit(request, slug), slug, what: file, largest: sends ? (LARGEST[file] ?? 0) : null }, async (dm) => {
      const { socket, release } = await hold(slug);
      try {
        if (response.destroyed) return;
        const whole = await this.#pass(request, response, socket, `${DM_PATH}/${file}`);
        if (whole && !sends) taken(request, dm, slug);
      } finally {
        release();
      }
    });
  }

  /** Takes a backup to make a campaign from, and says what it holds. */
  async receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'POST') return refuse(request, response, 405, 'method');
    const { admitNew, take, refused, limits } = this.#options;
    await this.#one(request, response, { admit: () => admitNew(request), slug: null, what: IMPORTED, largest: BACKUP_FILE_MAX }, async (dm) => {
      const gone = new AbortController();
      const late = setTimeout(() => response.destroy(), limits.transferMs);
      response.once('close', () => gone.abort());
      try {
        reply(response, 200, await take(dm, request, gone.signal));
      } catch (error) {
        if (response.destroyed) return;
        if (!(error instanceof BackupError || error instanceof TooHeavy)) throw error;
        refused(request, dm.account.id, null, `${IMPORTED}: ${error instanceof TooHeavy ? 'tooHeavy' : 'notBackup'}`);
        if (error instanceof BackupError) return refuse(request, response, 422, 'notBackup', error.message);
        console.error('a backup was not checked:', error);
        refuse(request, response, 422, 'tooHeavy');
      } finally {
        clearTimeout(late);
      }
    });
  }

  /** Does `work` for who may ask it, one file at a time for each account. */
  async #one(
    request: IncomingMessage,
    response: ServerResponse,
    { admit, slug, what, largest }: Asked,
    work: (dm: SignedIn) => Promise<void>,
  ): Promise<void> {
    const admitted = await admit();
    if (typeof admitted === 'number') return refuse(request, response, admitted, REFUSED[admitted] ?? 'refused');
    const { dm } = admitted;
    const note = (why: string): void => this.#options.refused(request, dm.account.id, slug, `${what}: ${why}`);
    const byPlan = (limit: PlanLimit): void => {
      note(limit);
      refuseByPlan(request, response, limit, largest ?? 0);
    };
    if ('limit' in admitted) return byPlan(admitted.limit);
    if (largest !== null) {
      // Said before it comes, and held to by the parser: nothing longer is read.
      const { 'content-length': length } = request.headers;
      if (length === undefined) return refuse(request, response, 411, 'length');
      if (Number(length) > largest) {
        note('tooBig');
        return refuse(request, response, 413, 'tooBig');
      }
      if (Number(length) > admitted.room) return byPlan('space');
    }
    const account = dm.account.id;
    if (this.#busy.has(account)) return refuse(request, response, 429, 'busy');
    if (this.#busy.size >= this.#options.limits.transfers) return refuse(request, response, 503, 'busy');
    this.#busy.add(account);
    try {
      await work(dm);
    } catch (error) {
      if (error instanceof CampaignRefused) {
        if (error.cause) console.error('a campaign did not open for a file:', error.cause);
        return refuse(request, response, 503, error.refusal);
      }
      console.error(error);
      if (response.headersSent) response.destroy();
      else refuse(request, response, 500, 'failed');
    } finally {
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
