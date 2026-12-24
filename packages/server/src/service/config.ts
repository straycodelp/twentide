// How the service is told where its things are: environment variables, read once at the start.
import { isIP } from 'node:net';
import { isAbsolute, relative, resolve } from 'node:path';
import { readEmail } from './accounts.ts';
import { CLIENT_HEADERS, proxyList, type ClientHeader } from './clients.ts';
import type { SmtpSettings } from './mail.ts';
import { changePlan, NO_LIMITS, type Plan } from './plans.ts';
import type { Registration } from './sign-in.ts';

const MAX_PORT = 65_535;
/** More would need more memory than one machine for a few tables has. */
const MAX_OPEN = 1000;
const MAX_EMAILS = 1_000_000;
const MAX_DISK_FREE_MB = 9_999_999;
const DEFAULT_SMTP_PORT = '587';
const DEFAULT_LISTEN = '127.0.0.1:8788';
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ServiceConfig {
  /** The folder of the service's data. */
  readonly dir: string
  /** The file of the service keys, outside `dir`: a copy of the data must not hold what opens it. */
  readonly keyFile: string
  readonly origin: string
  readonly address: string
  readonly port: number
  readonly proxies: readonly string[]
  /** The header in which they say who connects. */
  readonly clientHeader: ClientHeader
  readonly registration: Registration
  /** The plan of the accounts that were given none. */
  readonly plan: Plan
  /** How the emails to sign in go out; null writes them in the console. */
  readonly smtp: SmtpSettings | null
  /** Campaigns open at once; null for the program's own number. */
  readonly open: number | null
  /** Of these, those made by one account; null for the program's own number. */
  readonly openPerAccount: number | null
  /** The file of what whoever watches the service sends to know how it is; null tells nobody more than that it answers. */
  readonly healthSecretFile: string | null
  /** Emails that may go out in a day; null for the program's own number. */
  readonly emailsPerDay: number | null
  /** The free space, in megabytes, under which the disk is said to be low; null for the program's own number. */
  readonly diskFreeMb: number | null
  /** Whose key opens the backups of the service, `age1...`; null makes none. */
  readonly backupTo: string | null
}

type Env = Readonly<Record<string, string | undefined>>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function readOrigin(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || (text !== url.origin && text !== `${url.origin}/`)) throw new Error('TWENTIDE_ORIGIN is not an address such as https://example.com');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.has(url.hostname))) throw new Error('TWENTIDE_ORIGIN must be https, except on this machine');
  return url.origin;
}

function readListen(text: string): { readonly address: string, readonly port: number } {
  const [, inBrackets, bare, digits] = /^(?:\[([^\]]+)\]|([^:]+)):(\d{1,5})$/.exec(text) ?? [];
  const address = inBrackets ?? bare ?? '';
  const port = Number(digits);
  if (isIP(address) === 0 || !(port <= MAX_PORT)) throw new Error('TWENTIDE_LISTEN is not an address and a port such as 127.0.0.1:8788');
  return { address, port };
}

function readRegistration(text: string): Registration {
  if (text !== 'invite' && text !== 'open') throw new Error('TWENTIDE_REGISTRATION is not "invite" or "open"');
  return text;
}

function readClientHeader(text: string): ClientHeader {
  const header = CLIENT_HEADERS.find((known) => known === text.toLowerCase());
  if (header === undefined) throw new Error(`TWENTIDE_CLIENT_HEADER is not one of ${CLIENT_HEADERS.join(', ')}`);
  return header;
}

/** "none" is said, and not only left out, where anybody may make an account. */
function readPlan(text: string | undefined, registration: Registration): Plan {
  const words = (text ?? '').split(/\s+/).filter((w) => w !== '');
  if (words.length === 0 && registration === 'open') throw new Error('TWENTIDE_PLAN is not set: with open registration it says what an account may do, or "none"');
  if (words.length === 0 || words.join() === 'none') return NO_LIMITS;
  try {
    const plan = changePlan(NO_LIMITS, words);
    if (plan.until !== null) throw new Error('until is for the plan of one account');
    return plan;
  } catch (error) {
    throw new Error(`TWENTIDE_PLAN: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

const isPort = (text: string): boolean => /^\d{1,5}$/.test(text) && Number(text) > 0 && Number(text) <= MAX_PORT;

/** In a console nobody reads, whoever signs in would wait for ever: on a server the choice is made, and whole. */
function readSmtp(env: Env, origin: string): SmtpSettings | null {
  const way = env['TWENTIDE_MAIL']?.trim() || (origin.startsWith('http:') ? 'console' : '');
  if (way === 'console') return null;
  if (way !== 'smtp') throw new Error('TWENTIDE_MAIL is not "smtp" or "console"');
  const port = env['TWENTIDE_SMTP_PORT']?.trim() || DEFAULT_SMTP_PORT;
  if (!isPort(port)) throw new Error('TWENTIDE_SMTP_PORT is not a port');
  const from = readEmail(required(env, 'TWENTIDE_MAIL_FROM'));
  if (from === null) throw new Error('TWENTIDE_MAIL_FROM is not an email address');
  return { host: required(env, 'TWENTIDE_SMTP_HOST'), port: Number(port), user: required(env, 'TWENTIDE_SMTP_USER'), passwordFile: resolve(required(env, 'TWENTIDE_SMTP_PASSWORD_FILE')), from };
}

function readCount(env: Env, name: string, max: number): number | null {
  const text = env[name]?.trim();
  if (!text) return null;
  if (!/^\d{1,7}$/.test(text) || Number(text) < 1 || Number(text) > max) throw new Error(`${name} is not a number from 1 to ${max}`);
  return Number(text);
}

const readPath = (text: string | undefined): string | null => (text?.trim() ? resolve(text.trim()) : null);

function readBackupTo(text: string | undefined): string | null {
  if (!text) return null;
  if (!/^age1[0-9a-z]+$/.test(text)) throw new Error('TWENTIDE_BACKUP_TO is not a public key such as age1...');
  return text;
}

/** Throws, naming the variable, on what is missing or cannot be read. */
export function readConfig(env: Env): ServiceConfig {
  const dir = resolve(required(env, 'TWENTIDE_DATA'));
  const keyFile = resolve(required(env, 'TWENTIDE_KEY_FILE'));
  const inside = relative(dir, keyFile);
  if (!inside.startsWith('..') && !isAbsolute(inside)) throw new Error('TWENTIDE_KEY_FILE must be outside TWENTIDE_DATA');
  const proxies = (env['TWENTIDE_PROXIES'] ?? '').split(',').map((p) => p.trim()).filter((p) => p !== '');
  try {
    proxyList(proxies);
  } catch (error) {
    throw new Error(`TWENTIDE_PROXIES: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const registration = readRegistration(env['TWENTIDE_REGISTRATION']?.trim() || 'invite');
  const origin = readOrigin(required(env, 'TWENTIDE_ORIGIN'));
  return {
    dir,
    keyFile,
    origin,
    ...readListen(env['TWENTIDE_LISTEN']?.trim() || DEFAULT_LISTEN),
    proxies,
    clientHeader: readClientHeader(env['TWENTIDE_CLIENT_HEADER']?.trim() || 'x-forwarded-for'),
    registration,
    plan: readPlan(env['TWENTIDE_PLAN'], registration),
    smtp: readSmtp(env, origin),
    open: readCount(env, 'TWENTIDE_OPEN', MAX_OPEN),
    openPerAccount: readCount(env, 'TWENTIDE_OPEN_PER_ACCOUNT', MAX_OPEN),
    healthSecretFile: readPath(env['TWENTIDE_HEALTH_SECRET_FILE']),
    emailsPerDay: readCount(env, 'TWENTIDE_EMAILS_PER_DAY', MAX_EMAILS),
    diskFreeMb: readCount(env, 'TWENTIDE_DISK_FREE_MB', MAX_DISK_FREE_MB),
    backupTo: readBackupTo(env['TWENTIDE_BACKUP_TO']?.trim()),
  };
}
