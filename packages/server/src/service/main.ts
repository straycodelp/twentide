// The program of the service.
//   node dist/service.mjs        runs it, as the environment says (config.ts)
//   node dist/service.mjs key    writes a new service key
//   node dist/service.mjs invite <email>    lets that address have an account
//   node dist/service.mjs link <email>      the same, and writes a link that signs it in, good for a day
//   node dist/service.mjs plan              writes the plan of every account, and what it has of it
//   node dist/service.mjs plan <email> [campaigns=3] [players=6] [space=500MB] [until=2027-12-31]
//                                           changes what is named, "none" for no limit; "default" alone takes the plan away
//   node dist/service.mjs log [account=<email>] [campaign=<id>] [action=refused] [days=7]
//                                           writes what happened: who came in, what was refused and why, plans, space day by day
// The last four may run beside the service, which follows a change of plan within a minute.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readEmail } from './accounts.ts';
import { signInLink, type Mailer } from './api.ts';
import { readConfig } from './config.ts';
import { ServiceDatabase } from './database.ts';
import { accountsSecret, KEY_BYTES, parseServiceKeys } from './keys.ts';
import { errorsInLines } from './line-console.ts';
import { Operator } from './operator.ts';
import { planText } from './plans.ts';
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
async function onAccounts(command: 'invite' | 'link' | 'plan' | 'log', address: string | undefined, words: readonly string[]): Promise<void> {
  const { dir, keyFile, origin, registration, plan } = readConfig(process.env);
  const every = command === 'log' || (command === 'plan' && address === undefined);
  const email = command === 'log' ? null : readEmail(address);
  if (email === null && !every) throw new Error(`"${address ?? ''}" is not an email address`);
  mkdirSync(dir, { recursive: true });
  const database = new ServiceDatabase(join(dir, DATABASE_FILE));
  try {
    const operator = new Operator({ database, dir, plan });
    if (command === 'log') return say(operator.log(address === undefined ? [] : [address, ...words]).join('\n'));
    if (command === 'plan') {
      return say(email === null ? operator.plans().join('\n') : operator.plan(email, words));
    }
    if (email === null) return;
    const record = (action: 'invite' | 'operatorLink'): void => database.accounts.record({ action, account: database.accounts.invite(email).id, session: null, client: null });
    if (command === 'link') {
      const signIns = database.signIns({ origin, registration, secret: accountsSecret(parseServiceKeys(readKeyFile(keyFile))), emailsPerDay: SERVICE_LIMITS.emailsPerDay });
      const link = signInLink(origin, await signIns.operatorLink(email));
      record('operatorLink');
      return say(link);
    }
    if (!database.accounts.find(email)) record('invite');
    say(`${email} may sign in at ${origin}`);
  } finally {
    database.close();
  }
}

async function run(): Promise<void> {
  errorsInLines();
  const { dir, keyFile, origin, address, port, proxies, registration, plan } = readConfig(process.env);
  if (!existsSync(join(APP_DIR, 'index.html'))) throw new Error('the app is not built: npm run build -w @twentide/app');
  const keys = parseServiceKeys(readKeyFile(keyFile));
  mkdirSync(dir, { recursive: true });
  const service = Service.open({ dir, keys, packs: PACK_PATHS, code: PROGRAM_VERSION, appDir: APP_DIR, origin, proxies, registration, plan, mailer: toConsole, worker: join(here, 'worker.mjs') });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    service.stop().then(() => process.exit(0), fail);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);
  try {
    say(`${origin} on ${address}, port ${await service.listen(address, port)}`);
    say(`an account without a plan: ${planText(plan)}`);
  } catch (error) {
    await service.stop();
    throw error;
  }
}

function fail(error: unknown): void {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

async function main([command, address, ...words]: readonly string[]): Promise<void> {
  if (command === 'key') say(randomBytes(KEY_BYTES).toString('base64url'));
  else if (command === 'invite' || command === 'link' || command === 'plan' || command === 'log') await onAccounts(command, address, words);
  else if (command === undefined) await run();
  else throw new Error(`"${command}" is not a command: key, invite, link, plan, log`);
}

main(process.argv.slice(2)).catch(fail);
