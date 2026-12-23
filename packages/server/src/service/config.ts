// How the service is told where its things are: environment variables, read once at the start.
import { isIP } from 'node:net';
import { isAbsolute, relative, resolve } from 'node:path';
import { proxyList } from './clients.ts';
import { changePlan, NO_LIMITS, type Plan } from './plans.ts';
import type { Registration } from './sign-in.ts';

const MAX_PORT = 65_535;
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
  readonly registration: Registration
  /** The plan of the accounts that were given none. */
  readonly plan: Plan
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
  return { dir, keyFile, origin: readOrigin(required(env, 'TWENTIDE_ORIGIN')), ...readListen(env['TWENTIDE_LISTEN']?.trim() || DEFAULT_LISTEN), proxies, registration, plan: readPlan(env['TWENTIDE_PLAN'], registration) };
}
