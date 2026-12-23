// The program of the service.
//   node dist/service.mjs        runs it, as the environment says (config.ts)
//   node dist/service.mjs key    writes a new service key
//   node dist/service.mjs invite <email>    lets that address have an account
//   node dist/service.mjs link <email>      the same, and writes a link that signs it in, good for a day
// The last two may run beside the service.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readEmail } from './accounts.ts';
import { signInLink, type Mailer } from './api.ts';
import { readConfig } from './config.ts';
import { ServiceDatabase } from './database.ts';
import { accountsSecret, KEY_BYTES, parseServiceKeys } from './keys.ts';
import { DATABASE_FILE, Service, SERVICE_LIMITS } from './service.ts';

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

/** Until the service sends emails, whoever runs it reads here the code and the link. */
const toConsole: Mailer = async ({ email, code, link }) => say(`to sign in as ${email}: code ${code}, or ${link}`);

/** The operator's commands on accounts. */
async function onAccount(command: 'invite' | 'link', address: string | undefined): Promise<void> {
  const { dir, keyFile, origin, registration } = readConfig(process.env);
  const email = readEmail(address);
  if (email === null) throw new Error(`"${address ?? ''}" is not an email address`);
  mkdirSync(dir, { recursive: true });
  const database = new ServiceDatabase(join(dir, DATABASE_FILE));
  try {
    if (command === 'link') {
      const signIns = database.signIns({ origin, registration, secret: accountsSecret(parseServiceKeys(readKeyFile(keyFile))), emailsPerDay: SERVICE_LIMITS.emailsPerDay });
      return say(signInLink(origin, await signIns.operatorLink(email)));
    }
    database.accounts.invite(email);
    say(`${email} may sign in at ${origin}`);
  } finally {
    database.close();
  }
}

async function run(): Promise<void> {
  const { dir, keyFile, origin, address, port, proxies, registration } = readConfig(process.env);
  if (!existsSync(join(APP_DIR, 'index.html'))) throw new Error('the app is not built: npm run build -w @twentide/app');
  const keys = parseServiceKeys(readKeyFile(keyFile));
  mkdirSync(dir, { recursive: true });
  const service = Service.open({ dir, keys, packs: PACK_PATHS, code: PROGRAM_VERSION, appDir: APP_DIR, origin, proxies, registration, mailer: toConsole, worker: join(here, 'worker.mjs') });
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

async function main([command, address]: readonly string[]): Promise<void> {
  if (command === 'key') say(randomBytes(KEY_BYTES).toString('base64url'));
  else if (command === 'invite' || command === 'link') await onAccount(command, address);
  else if (command === undefined) await run();
  else throw new Error(`"${command}" is not a command: key, invite, link`);
}

main(process.argv.slice(2)).catch(fail);
