// The process of one open campaign. Its queries and its packs keep only itself waiting, and what kills it kills no
// other table. The service starts it, sends it connections over a local socket, and stops it.
import { join } from 'node:path';
import type { Connection } from '@twentide/core';
import { Desk, type DeskFiles, type Reach } from '../desk.ts';
import { joinUrl, type Host } from '../host.ts';
import { createHttpServer } from '../http.ts';
import { readPackFiles } from '../packs.ts';
import { serviceSealer } from './keys.ts';
import { takeLock } from './lock.ts';
import type { FromWorker, OpenCampaign, ToWorker } from './messages.ts';

/** How long the process that had the campaign before may take to let it go. */
const LOCK_WAIT_MS = 10_000;

/** The devices come from the service's socket, for as long as the campaign has a table. */
class SocketReach implements Reach {
  readonly publicNetwork = false;
  readonly #page: string;
  #host: Host | null = null;

  constructor(page: string) {
    this.#page = page;
  }

  async open(host: Host): Promise<void> {
    this.#host = host;
  }

  async close(): Promise<void> {
    this.#host = null;
  }

  get joinUrls(): string[] {
    return this.#host ? [joinUrl(this.#page, this.#host.joinPayload())] : [];
  }

  accept(connection: Connection): void {
    void (this.#host ? this.#host.gateway.accept(connection) : connection.close());
  }
}

/** A server has no dialogs: nothing is picked. */
const noFiles: DeskFiles = {
  pickPack: async () => null,
  pickBackup: async () => null,
  saveBackup: async () => null,
  pickBackupFolder: async () => null,
};

const tell = (message: FromWorker): Promise<void> =>
  new Promise((done) => {
    if (process.connected) process.send?.(message, undefined, undefined, () => done());
    else done();
  });

/** Opens the campaign and takes connections; returns what stops it. */
async function open(message: OpenCampaign, changed: (desk: Desk) => void): Promise<() => Promise<void>> {
  const { dir, keys, packs, code, page, socket, create } = message;
  const lock = takeLock(join(dir, 'lock.db'), LOCK_WAIT_MS);
  const reach = new SocketReach(page);
  const desk = new Desk({
    dir,
    sealer: serviceSealer(keys),
    packs: readPackFiles(packs),
    code,
    reach,
    files: noFiles,
    keepAwake: () => () => {},
    lastingInvitation: true,
    changed: () => changed(desk),
  });
  await desk.start();
  if (create) await desk.create(create);
  const { phase, failure } = desk.snapshot();
  const [invitation] = reach.joinUrls;
  if (phase !== 'open' || invitation === undefined) {
    await desk.stop();
    throw new Error(`the campaign did not open: ${failure?.detail ?? phase}`);
  }
  const server = createHttpServer({ appDir: null, onConnection: (connection) => reach.accept(connection) });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(socket, done);
  });
  await tell({ t: 'ready', invitation });
  return async () => {
    await desk.stop();
    const closed = new Promise<void>((done) => server.close(() => done()));
    server.closeAllConnections();
    await closed;
    lock.release();
  };
}

/** Runs this process as that of a campaign. `changed` is called when what the DM would see of it does. */
export function runCampaign(changed: (desk: Desk) => void = () => {}): void {
  let opening: Promise<() => Promise<void>> | null = null;
  let stopping = false;

  /** Ends the process once what the table is doing is stored. */
  const stop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    const close = await opening?.catch(() => null);
    await close?.();
    process.exit(0);
  };

  process.on('message', (message: ToWorker) => {
    if (message.t === 'ping') void tell({ t: 'pong' });
    else if (message.t === 'stop') void stop();
    else if (!opening) {
      opening = open(message, changed);
      opening.catch(async (error: unknown) => {
        await tell({ t: 'failed', detail: error instanceof Error ? error.message : String(error) });
        process.exit(1);
      });
    }
  });
  // Without the service nobody reaches this process, and a new service opens the campaign again.
  process.on('disconnect', () => void stop());
  // Sent to the whole group: the service stops its campaigns itself.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {});
}
