// The program of the service.
//   node dist/service.mjs        runs it, as the environment says (config.ts)
//   node dist/service.mjs key    writes a new service key
//   node dist/service.mjs invite <email>    lets that address have an account
//   node dist/service.mjs link <email>      the same, and writes a link that signs it in, good for a day
//   node dist/service.mjs delete <email> [yes]   says what goes with that account, its campaigns included; with "yes" deletes it
//   node dist/service.mjs plan              writes the plan of every account, and what it has of it
//   node dist/service.mjs plan <email> [campaigns=3] [players=6] [space=500MB] [until=2027-12-31]
//                                           changes what is named, "none" for no limit; "default" alone takes the plan away
//   node dist/service.mjs log [account=<email>] [campaign=<id>] [action=refused] [days=7]
//                                           writes what happened: who came in, what was refused and why, plans, space day by day
//   node dist/service.mjs mail <email>      sends a trial email
//   node dist/service.mjs backup-key        writes a new pair of keys for the backups; the private one is kept away from here
//   node dist/service.mjs backup > <file>   writes the whole service, encrypted for TWENTIDE_BACKUP_TO; ends with 3 when a campaign is damaged
//   node dist/service.mjs restore <private key file> < <file>
//                                           puts a backup where TWENTIDE_DATA has nothing
// All but "key", "backup-key" and "restore" may run beside the service, which follows a change of plan, or an account deleted, within a minute.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readEmail } from './accounts.ts';
import { signInLink } from './api.ts';
import { readConfig } from './config.ts';
import { ServiceDatabase } from './database.ts';
import { accountsSecret, KEY_BYTES, parseServiceKeys } from './keys.ts';
import { errorsInLines } from './line-console.ts';
import { smtpPost, type Post, type SmtpSettings } from './mail.ts';
import { Operator } from './operator.ts';
import { planText } from './plans.ts';
import { DATABASE_FILE, Service, SERVICE_LIMITS } from './service.ts';
import { makeBackupKey, restoreService, writeServiceBackup } from './service-backup.ts';

/** Replaced when the program is bundled. */
declare const PROGRAM_VERSION: string;

const here = import.meta.dirname;
const APP_DIR = resolve(here, '../../app/dist');
const PACK_PATHS = [resolve(here, '../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')];

const say = (text: string): void => void process.stdout.write(`${text}\n`);

/** How the program ends when a backup was made or restored, and not all of it is whole. */
const DAMAGED_EXIT = 3;

function readSecret(what: string, path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`${what} cannot be read: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
const readKeyFile = (path: string): string => readSecret('the service keys', path);

/** Without an email server, whoever runs the service reads here the code and the link. */
const toConsole: Post = {
  send: async ({ email, code, link }) => say(`to sign in as ${email}: code ${code}, or ${link}`),
  sendDeletion: async ({ email, due, reminder }) => say(`${reminder ? 'reminder: ' : ''}the account ${email} will be deleted on ${new Date(due).toISOString()}`),
  trial: async () => {
    throw new Error('TWENTIDE_MAIL is not "smtp": emails are written in the console');
  },
  check: async () => {},
  works: () => null,
};

/** As long as nobody can guess: whoever asks may try for ever. */
const HEALTH_SECRET_MIN = 32;
function readHealthSecret(path: string): string {
  const secret = readSecret('the secret of /health', path).trim();
  if (secret.length < HEALTH_SECRET_MIN || /\s/.test(secret)) throw new Error(`the secret of /health is not one line of at least ${HEALTH_SECRET_MIN} characters`);
  return secret;
}

const postOf = (smtp: SmtpSettings | null): Post => (smtp ? smtpPost(smtp, readSecret('the password of the email server', smtp.passwordFile).trim()) : toConsole);

/** The operator's commands on accounts. */
async function onAccounts(command: 'invite' | 'link' | 'delete' | 'plan' | 'log', address: string | undefined, words: readonly string[]): Promise<void> {
  const { dir, keyFile, origin, registration, plan, emailsPerDay } = readConfig(process.env);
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
    if (command === 'delete') return say(operator.remove(email, words));
    const record = (action: 'invite' | 'operatorLink'): void => database.accounts.record({ action, account: database.accounts.invite(email).id, session: null, client: null });
    if (command === 'link') {
      const signIns = database.signIns({ origin, registration, secret: accountsSecret(parseServiceKeys(readKeyFile(keyFile))), emailsPerDay: emailsPerDay ?? SERVICE_LIMITS.emailsPerDay });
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

async function sendTrial(address: string | undefined): Promise<void> {
  const email = readEmail(address);
  if (email === null) throw new Error(`"${address ?? ''}" is not an email address`);
  await postOf(readConfig(process.env).smtp).trial(email);
  say(`sent to ${email}`);
}

async function writeKeyPair(): Promise<void> {
  const { publicKey, privateKey } = await makeBackupKey();
  say(`# public key, for TWENTIDE_BACKUP_TO: ${publicKey}\n${privateKey}`);
}

function sayDamaged(damaged: readonly string[]): void {
  if (damaged.length === 0) return;
  process.stderr.write(`these campaigns cannot be read: ${damaged.join(', ')}\n`);
  process.exitCode = DAMAGED_EXIT;
}

async function backup(): Promise<void> {
  errorsInLines();
  const { dir, keyFile, backupTo } = readConfig(process.env);
  if (backupTo === null) throw new Error('TWENTIDE_BACKUP_TO is not set: a backup holds the service keys, and is only written encrypted');
  if (process.stdout.isTTY) throw new Error('the backup goes to a file: backup > <file>');
  const { campaigns, damaged } = await writeServiceBackup({ dir, keys: readKeyFile(keyFile), to: backupTo, code: PROGRAM_VERSION }, process.stdout);
  // Not on the standard output, which is the backup.
  process.stderr.write(`campaigns: ${campaigns}\n`);
  sayDamaged(damaged);
}

async function restore(privateKeyFile: string | undefined): Promise<void> {
  const { dir, keyFile } = readConfig(process.env);
  if (privateKeyFile === undefined) throw new Error('restore <private key file> < <file>');
  // As `age` writes such files, with comments.
  const privateKey = readSecret('the private key', privateKeyFile).split('\n').find((line) => line.startsWith('AGE-SECRET-KEY-')) ?? '';
  const { made, campaigns, damaged } = await restoreService({ dir, keyFile, privateKey }, process.stdin);
  say(`restored the service of ${made}, campaigns: ${campaigns}. Everybody signs in again.`);
  sayDamaged(damaged);
}

async function run(): Promise<void> {
  errorsInLines();
  const { dir, keyFile, origin, address, port, proxies, clientHeader, registration, plan, smtp, open, openPerAccount, healthSecretFile, emailsPerDay, diskFreeMb, backupTo } = readConfig(process.env);
  if (!existsSync(join(APP_DIR, 'index.html'))) throw new Error('the app is not built: npm run build -w @twentide/app');
  const keys = parseServiceKeys(readKeyFile(keyFile));
  mkdirSync(dir, { recursive: true });
  const post = postOf(smtp);
  const service = Service.open({
    dir,
    keys,
    packs: PACK_PATHS,
    code: PROGRAM_VERSION,
    appDir: APP_DIR,
    origin,
    proxies,
    clientHeader,
    registration,
    plan,
    mailer: post.send,
    mailDeletion: post.sendDeletion,
    mailWorks: post.works,
    healthSecret: healthSecretFile === null ? null : readHealthSecret(healthSecretFile),
    worker: join(here, 'worker.mjs'),
    limits: { ...(open !== null && { open }), ...(openPerAccount !== null && { openPerAccount }), ...(emailsPerDay !== null && { emailsPerDay }), ...(diskFreeMb !== null && { diskFreeMb }) },
  });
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
    say(smtp ? `emails go out through ${smtp.host}` : 'emails are written here, and not sent');
    if (backupTo === null) say('TWENTIDE_BACKUP_TO is not set: no backup of this service can be made');
    // Who is signed in plays on without emails: a server that does not answer is no reason to stop.
    post.check().catch((error: unknown) => console.error('the email server does not take emails:', error));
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
  else if (command === 'invite' || command === 'link' || command === 'delete' || command === 'plan' || command === 'log') await onAccounts(command, address, words);
  else if (command === 'mail') await sendTrial(address);
  else if (command === 'backup-key') await writeKeyPair();
  else if (command === 'backup') await backup();
  else if (command === 'restore') await restore(address);
  else if (command === undefined) await run();
  else throw new Error(`"${command}" is not a command: key, invite, link, delete, plan, log, mail, backup-key, backup, restore`);
}

main(process.argv.slice(2)).catch(fail);
