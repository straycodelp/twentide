// A service in a process of its own, built from the sources, on data that ends with it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundle } from '../../../server/scripts/bundle.ts';

const PACK = join(import.meta.dirname, '../../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json');
const APP = join(import.meta.dirname, '../../../app/dist');
/** The process of a campaign as the service really runs it. */
export const WORKER = join(import.meta.dirname, '../../../server/src/service/worker.ts');

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

export interface Started {
  /** The line the runner wrote once it was ready. */
  readonly line: string
  /** Gives the runner a line, and returns the one it answers. */
  readonly ask: (line: string) => Promise<string>
  readonly stop: () => Promise<void>
}

/** Runs `runner`, which is given the data folder, the worker, the SRD pack, the app, the port and the origin. */
export async function startService(runner: string, worker: string): Promise<Started> {
  const root = await mkdtemp(join(tmpdir(), 'twentide-service-e2e-'));
  const [data, builtWorker, run] = ['data', 'worker.mjs', 'run.mjs'].map((name) => join(root, name)) as [string, string, string];
  await mkdir(data);
  await Promise.all([bundle(worker, builtWorker), bundle(join(import.meta.dirname, runner), run)]);
  const port = String(await freePort());
  const child = spawn(process.execPath, [run, data, builtWorker, PACK, APP, port, `http://127.0.0.1:${port}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const gone = once(child, 'exit');
  const [line] = (await Promise.race([once(child.stdout, 'data'), gone.then(() => Promise.reject(new Error('the service ended')))])) as [Buffer];
  return {
    line: line.toString().trim(),
    ask: async (given) => {
      const answer = once(child.stdout, 'data') as Promise<[Buffer]>;
      child.stdin.write(`${given}\n`);
      return (await answer)[0].toString().trim();
    },
    stop: async () => {
      child.stdin.end();
      await gone;
      await rm(root, { recursive: true, force: true });
    },
  };
}
