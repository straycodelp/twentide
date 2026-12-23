// The files the DM of a campaign on a server sends and takes: packs and backups, over HTTP. Who asks, and how much they
// may send, was checked by the service.
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { BackupError } from '../backup.ts';
import type { PickedPack } from '../bridge.ts';
import type { Desk, DeskFiles } from '../desk.ts';
import { DM_PATH, pathOf, SECURITY_HEADERS } from '../http.ts';
import { checkBackupApart, checkPackApart, TooHeavy } from './check-file.ts';
import type { OpenCampaign } from './messages.ts';
import { withoutPaths } from './without-paths.ts';

/** The name of the file sent or taken, percent-encoded. */
export const FILE_NAME_HEADER = 'x-file-name';
const NAME_MAX = 200;

function nameOf(request: IncomingMessage): string {
  try {
    return decodeURIComponent(String(request.headers[FILE_NAME_HEADER] ?? '')).slice(0, NAME_MAX);
  } catch {
    return '';
  }
}

/** What is said of a pack sent: what it is, or what is wrong with it. */
type PackAnswer = PickedPack | { readonly problem: 'tooHeavy', readonly detail: string };

export class CampaignFiles {
  readonly #desk: () => Desk;
  readonly #open: OpenCampaign;
  readonly #folder: string;
  readonly #refused: (what: string) => void;

  /** `refused` is told each file that is not taken, and why. */
  constructor(open: OpenCampaign, desk: () => Desk, refused: (what: string) => void) {
    this.#refused = refused;
    this.#open = open;
    this.#desk = desk;
    this.#folder = join(open.dir, 'transfers');
    this.clear();
  }

  /** A server has no dialogs: files come and go here. */
  readonly forDesk: DeskFiles = {
    pickPack: async () => null,
    pickBackup: async () => null,
    saveBackup: async () => null,
    pickBackupFolder: async () => null,
    release: (path) => rmSync(dirname(path), { recursive: true, force: true }),
  };

  /** Takes away what was left: nothing picked outlives its process. */
  clear(): void {
    rmSync(this.#folder, { recursive: true, force: true });
  }

  async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const asked = `${request.method} ${pathOf(request)}`;
    const place = join(this.#folder, randomBytes(16).toString('hex'));
    const gone = new AbortController();
    response.once('close', () => gone.abort());
    try {
      mkdirSync(place, { recursive: true });
      const path = join(place, 'file');
      if (asked === `GET ${DM_PATH}/backup`) return await this.#send(path, response);
      if (asked === `POST ${DM_PATH}/pack`) {
        const picked = await this.#takePack(request, path, gone.signal);
        if (picked.problem !== null) this.#refused(`pack: ${picked.problem}`);
        return reply(response, 200, picked);
      }
      if (asked === `POST ${DM_PATH}/backup`) return reply(response, 200, await this.#takeBackup(request, path, gone.signal));
      this.forDesk.release?.(path);
      reply(response, 404, { error: 'notFound' });
    } catch (error) {
      rmSync(place, { recursive: true, force: true });
      if (response.destroyed) return;
      if (response.headersSent) return void response.destroy();
      if (!(error instanceof BackupError)) console.error(`"${asked}" failed:`, error);
      if (error instanceof TooHeavy || error instanceof BackupError) this.#refused(`backup: ${error instanceof TooHeavy ? 'tooHeavy' : 'notBackup'}`);
      if (error instanceof TooHeavy) reply(response, 422, { error: 'tooHeavy' });
      else if (error instanceof BackupError) reply(response, 422, { error: 'notBackup', detail: withoutPaths(error.message, this.#open.dir) });
      else reply(response, 500, { error: 'failed' });
    }
  }

  async #takePack(request: IncomingMessage, path: string, signal: AbortSignal): Promise<PackAnswer> {
    await pipeline(request, createWriteStream(path));
    try {
      const picked = await this.#desk().checkPack(path, {
        name: nameOf(request),
        check: (at, loaded, builtIn) => checkPackApart({ path: at, loaded, builtIn }, this.#open.check, signal),
      });
      return picked.problem === null ? picked : { ...picked, detail: withoutPaths(picked.detail, this.#open.dir) };
    } catch (error) {
      if (!(error instanceof TooHeavy) || signal.aborted) throw error;
      console.error('a pack was not checked:', error);
      return { problem: 'tooHeavy', detail: '' };
    } finally {
      rmSync(dirname(path), { recursive: true, force: true });
    }
  }

  /** The file stays until the backup is restored, or others are picked. */
  async #takeBackup(request: IncomingMessage, path: string, signal: AbortSignal): Promise<unknown> {
    const { keys, packs, code, check } = this.#open;
    await pipeline(request, createWriteStream(path));
    return this.#desk().checkBackup(path, async (at) => {
      const info = await checkBackupApart({ path: at, keys, packs, code }, check, signal);
      for (const end of ['', '-wal', '-shm']) rmSync(join(dirname(at), `trial.db${end}`), { force: true });
      return info;
    });
  }

  async #send(path: string, response: ServerResponse): Promise<void> {
    const name = await this.#desk().backupName();
    await this.#desk().saveBackup(path);
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Length': statSync(path).size,
      'Content-Disposition': 'attachment',
      'Cache-Control': 'no-store',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    });
    await pipeline(createReadStream(path), response);
    this.forDesk.release?.(path);
  }
}

function reply(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
}
