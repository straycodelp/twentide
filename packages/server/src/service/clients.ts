// Who connects to the service, by address, and how much each address may. Checked before a campaign is opened.
import { BlockList, isIP } from 'node:net';

export interface ClientLimits {
  /** Connections open at once, from everywhere. */
  readonly connections: number
  /** Connections open at once from one address: a home, or the many phones behind one of a mobile operator's. */
  readonly clientConnections: number
  /** New connections a minute from one address, which may also come all at once. */
  readonly clientPerMinute: number
}

/**
 * Where the proxies write who connects: each adds an address at the end of the first; Cloudflare writes the second
 * itself, over whatever the client sent.
 */
export const CLIENT_HEADERS = ['x-forwarded-for', 'cf-connecting-ip'] as const;
export type ClientHeader = (typeof CLIENT_HEADERS)[number];

const MINUTE_MS = 60_000;
const FAMILY = { 4: 'ipv4', 6: 'ipv6' } as const;

/** The proxies whose word on who connects is taken: addresses, or networks such as `172.16.0.0/12`. */
export function proxyList(proxies: readonly string[]): BlockList {
  const list = new BlockList();
  for (const proxy of proxies) {
    const [address = '', prefix, ...rest] = proxy.split('/');
    const family = isIP(address);
    const bits = family === 4 ? 32 : 128;
    if (family === 0 || rest.length > 0 || (prefix !== undefined && !(/^\d{1,3}$/.test(prefix) && Number(prefix) <= bits))) throw new Error(`"${proxy}" is not an address or a network`);
    list.addSubnet(address, prefix === undefined ? bits : Number(prefix), FAMILY[family as 4 | 6]);
  }
  return list;
}

/** An IPv4 address written as IPv6, as a socket listening on both gives it, is the IPv4 one. */
const plain = (address: string): string => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;

const isProxy = (address: string, proxies: BlockList): boolean => {
  const family = isIP(address);
  return family !== 0 && proxies.check(address, FAMILY[family as 4 | 6]);
};

/**
 * The address a request comes from: `remote`, or, when that is a proxy of ours, the last one in `forwarded`
 * (their header) that is not. What stands before it was written by the client, who may write anything.
 */
export function clientAddress(remote: string, forwarded: string | undefined, proxies: BlockList): string {
  let client = plain(remote);
  for (const hop of (forwarded ?? '').split(',').toReversed()) {
    const address = plain(hop.trim());
    if (!isProxy(client, proxies) || isIP(address) === 0) break;
    client = address;
  }
  return client;
}

const groups = (part: string): string[] => (part === '' ? [] : part.split(':'));

/** What is counted as one client: an IPv4 address, or the 64 bits of an IPv6 network, whose addresses one machine may all use. */
export function clientOf(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = '', tail] = address.replace(/%.*$/, '').toLowerCase().split('::');
  const [before, after] = [groups(head), groups(tail ?? '')];
  // An IPv4 address at the end stands for two groups.
  const length = before.length + after.length + (address.includes('.') ? 1 : 0);
  const whole = tail === undefined ? before : [...before, ...Array.from({ length: 8 - length }, () => '0'), ...after];
  return `${whole.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':')}::/64`;
}

interface Client {
  readonly open: number
  /** New connections it may still make, at `at`. */
  readonly left: number
  readonly at: number
}

export class Clients {
  readonly #limits: ClientLimits;
  readonly #clients = new Map<string, Client>();
  #open = 0;
  #swept = 0;

  constructor(limits: ClientLimits) {
    this.#limits = limits;
  }

  /** The clients remembered: those connected, and those that connected in the last minute. */
  get size(): number {
    return this.#clients.size;
  }

  /** Counts a new connection of `client`, until `leave`; or the status that refuses it, and nothing is counted. */
  enter(client: string, now: number): 429 | 503 | null {
    this.#sweep(now);
    const { connections, clientConnections } = this.#limits;
    const { open, left } = this.#now(client, now);
    if (open >= clientConnections || left < 1) return 429;
    if (this.#open >= connections) return 503;
    this.#clients.set(client, { open: open + 1, left: left - 1, at: now });
    this.#open++;
    return null;
  }

  leave(client: string): void {
    const found = this.#clients.get(client);
    if (!found || found.open === 0) return;
    this.#clients.set(client, { ...found, open: found.open - 1 });
    this.#open--;
  }

  #now(client: string, now: number): Client {
    const { clientPerMinute } = this.#limits;
    const found = this.#clients.get(client);
    if (!found) return { open: 0, left: clientPerMinute, at: now };
    return { open: found.open, left: Math.min(clientPerMinute, found.left + (Math.max(0, now - found.at) * clientPerMinute) / MINUTE_MS), at: now };
  }

  /** Forgets, once a minute, who is gone and may again make every connection. */
  #sweep(now: number): void {
    if (now - this.#swept < MINUTE_MS) return;
    this.#swept = now;
    for (const [client, { open, at }] of this.#clients) if (open === 0 && now - at >= MINUTE_MS) this.#clients.delete(client);
  }
}
