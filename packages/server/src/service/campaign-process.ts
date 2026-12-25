// The process of one open campaign. Its queries and its packs keep only itself waiting, and what kills it kills no
// other table. The service starts it, sends it connections over a local socket, and stops it.
import { basename, join } from 'node:path';
import type { Connection } from '@twentide/core';
import type { Vouched } from '@twentide/table';
import { Desk, type Reach } from '../desk.ts';
import { joinUrl, type Host } from '../host.ts';
import { CampaignFiles } from './campaign-files.ts';
import { runCheck } from './check-file.ts';
import { CONNECTION_HEADER, PERSON_HEADER } from './forward.ts';
import { createHttpServer } from '../http.ts';
import { readPackFiles } from '../packs.ts';
import { serviceSealer } from './keys.ts';
import { takeLock } from './lock.ts';
import { DmChannel } from './dm-channel.ts';
import type { FromWorker, OpenCampaign, ToWorker } from './messages.ts';
import type { Terms } from '../terms.ts';
import { errorsInLines } from './line-console.ts';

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

  get isOpen(): boolean {
    return this.#host !== null;
  }

  accept(connection: Connection, vouched: Vouched): void {
    void (this.#host ? this.#host.gateway.accept(connection, vouched) : connection.close());
  }
}

/** The campaigns replaced by a restore that are kept: nobody but who runs the service can reach them. */
const REPLACED_KEPT = 3;

/** An open campaign, as this process drives it. */
interface Running {
  readonly setTerms: (terms: Terms) => void
  readonly stop: () => Promise<void>
}

/** What a program built on this one may add. */
export interface CampaignHooks {
  /** Called when what the DM would see of the campaign changes. */
  readonly changed?: (desk: Desk) => void
}

const tell = (message: FromWorker): Promise<void> =>
  new Promise((done) => {
    if (process.connected) process.send?.(message, undefined, undefined, () => done());
    else done();
  });

/** Takes connections, also when the campaign does not open: its DM may restore it. */
async function open(message: OpenCampaign, { changed = () => {} }: CampaignHooks): Promise<Running> {
  const { dir, keys, packs, code, page, socket, create, terms } = message;
  const lock = takeLock(join(dir, 'lock.db'), LOCK_WAIT_MS);
  const reach = new SocketReach(page);
  let channel: DmChannel | null = null;
  let told: string | null | undefined;
  const tellInvitation = async (): Promise<void> => {
    const [invitation = null] = reach.joinUrls;
    if (invitation === told) return;
    told = invitation;
    await tell({ t: 'invitation', invitation });
  };
  let named: string | null = null;
  /** Nothing when the campaign is not open: the name it had stands. */
  const tellName = async (): Promise<void> => {
    const name = desk.campaignName;
    if (name === null || name === named) return;
    named = name;
    await tell({ t: 'name', name });
  };
  const refused = (detail: string): void => void tell({ t: 'noted', action: 'refused', detail });
  const files = new CampaignFiles(message, () => desk, refused);
  const desk: Desk = new Desk({
    dir,
    sealer: serviceSealer(keys),
    packs: readPackFiles(packs),
    code,
    reach,
    files: files.forDesk,
    keepAwake: () => () => {},
    lastingInvitation: true,
    replacedKept: REPLACED_KEPT,
    replacedDropped: (count) => void tell({ t: 'noted', action: 'dropReplaced', detail: `files=${count}` }),
    refused: (command, code) => refused(`${command}: ${code}`),
    terms,
    players: (players) => void tell({ t: 'players', players }),
    changed: () => {
      void tellInvitation();
      void tellName();
      channel?.changed();
      changed(desk);
    },
  });
  await desk.start();
  if (create && 'backup' in create) await desk.restoreBackup((await desk.checkBackup(create.backup)).id);
  else if (create) await desk.create(create);
  const { phase, failure } = desk.snapshot();
  if (phase !== 'open') console.error(`the campaign did not open: ${failure?.detail ?? phase}`);
  const dm = new DmChannel(desk, { folder: dir, done: (by, action) => void tell({ t: 'done', by, action }) });
  channel = dm;
  /** Lets in a device of a player whose account the service knows. */
  const admit = async (device: string, person: string, by: string): Promise<void> => {
    try {
      if (await desk.admitKnown(device, person)) await tell({ t: 'done', by, action: 'admitDevice' });
    } catch (error) {
      console.error('a device of a player was not admitted, and waits for the DM:', error);
    }
  };
  const server = createHttpServer({
    appDir: null,
    isOpen: () => reach.isOpen,
    onConnection: (connection, { headers }) => {
      const by = String(headers[CONNECTION_HEADER] ?? '');
      const known = headers[PERSON_HEADER];
      reach.accept(connection, {
        admitted: () => void tell({ t: 'admitted', by }),
        joined: (person, name) => void tell({ t: 'player', by, person, name }),
        ...(typeof known === 'string' && { admit: (device: string) => admit(device, known, by) }),
      });
    },
    onDm: (screens, { headers }) => dm.accept(screens, String(headers[CONNECTION_HEADER] ?? '')),
    onRequest: (request, response) => void files.answer(request, response),
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(socket, done);
  });
  await tellInvitation();
  await tellName();
  await tell({ t: 'ready' });
  return {
    setTerms: (next) => desk.setTerms(next),
    stop: async () => {
      dm.stop();
      await desk.stop();
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await closed;
      files.clear();
      lock.release();
    },
  };
}

/** Runs this process as that of a campaign, or of the check of a file for one. */
export function runCampaign(hooks: CampaignHooks = {}): void {
  errorsInLines();
  let opening: Promise<Running> | null = null;
  let stopping = false;

  /** Ends the process once what the table is doing is stored. */
  const stop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    const running = await opening?.catch(() => null);
    await running?.stop();
    process.exit(0);
  };

  process.on('message', (message: ToWorker) => {
    if (message.t === 'ping') void tell({ t: 'pong' });
    else if (message.t === 'stop') void stop();
    else if (message.t === 'check') void runCheck(message);
    // One that does not open says so by itself.
    else if (message.t === 'terms') void opening?.then((running) => running.setTerms(message.terms), () => {});
    else if (!opening) {
      errorsInLines(basename(message.dir));
      opening = open(message, hooks);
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
