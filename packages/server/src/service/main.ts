// The program of the service.
//   node dist/service.mjs        runs it, as the environment says (config.ts)
//   node dist/service.mjs key    writes a new service key
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readConfig } from './config.ts';
import { KEY_BYTES, parseServiceKeys } from './keys.ts';
import { Service } from './service.ts';

/** Replaced when the program is bundled. */
declare const PROGRAM_VERSION: string;

const here = import.meta.dirname;
const APP_DIR = resolve(here, '../../app/dist');
const PACK_PATHS = [resolve(here, '../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')];

const say = (text: string): void => void process.stdout.write(`${text}\n`);

function readKeyFile(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`the service keys cannot be read: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

async function run(): Promise<void> {
  const { dir, keyFile, origin, address, port, proxies } = readConfig(process.env);
  if (!existsSync(join(APP_DIR, 'index.html'))) throw new Error('the app is not built: npm run build -w @twentide/app');
  const keys = parseServiceKeys(readKeyFile(keyFile));
  mkdirSync(dir, { recursive: true });
  const service = Service.open({ dir, keys, packs: PACK_PATHS, code: PROGRAM_VERSION, appDir: APP_DIR, origin, proxies, worker: join(here, 'worker.mjs') });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    service.stop().then(() => process.exit(0), fail);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);
  try {
    say(`${origin} on ${address}, port ${await service.listen(address, port)}`);
  } catch (error) {
    await service.stop();
    throw error;
  }
}

function fail(error: unknown): void {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

if (process.argv[2] === 'key') say(randomBytes(KEY_BYTES).toString('base64url'));
else run().catch(fail);
