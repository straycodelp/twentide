// The table on the local network: the address it listens on, followed as the machine's changes, and the QR's links.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lanAddresses } from './addresses.ts';
import type { Reach } from './desk.ts';
import { joinUrl, type Host } from './host.ts';
import { Listener } from './listener.ts';

export const DEFAULT_PORT = 8787;
export const LOOPBACK = '127.0.0.1';
/** How often a change of network is looked for, to follow the machine's address. */
const NETWORK_CHECK_MS = 5000;
/** Looks at the network's category every so many checks: another network can give the same address. */
const PROFILE_EVERY = 12;

/** Whether the network the table listens on is one to warn about. */
export interface NetworkWarning {
  readonly warns: boolean
  /** Looks at the network of `address`; true when whether to warn changed. */
  check(address: string): Promise<boolean>
  /** The DM trusts the network looked at last. */
  trust(): void
}

export interface LanOptions {
  /** The built app served to the phones, once it is there. */
  readonly appDir: string | null
  readonly port?: number
  readonly network: NetworkWarning
}

interface Open {
  readonly host: Host
  readonly listener: Listener
  readonly changed: () => void
  readonly timer: ReturnType<typeof setInterval>
}

export class Lan implements Reach {
  readonly #options: LanOptions;
  #open: Open | null = null;
  /** Where the table listened last: it opens again there, so the QR on the screen stays good. */
  #last: { readonly address: string, readonly port: number } | null = null;
  #addresses = '';
  #checks = 0;

  constructor(options: LanOptions) {
    this.#options = options;
  }

  async open(host: Host, changed: () => void): Promise<void> {
    const { appDir, port } = this.#options;
    const found = lanAddresses();
    const address = this.#last && found.includes(this.#last.address) ? this.#last.address : (found[0] ?? LOOPBACK);
    const listener = await Listener.open(
      {
        appDir: appDir !== null && existsSync(join(appDir, 'index.html')) ? appDir : null,
        onConnection: (connection) => void host.gateway.accept(connection),
      },
      address,
      this.#last?.port ?? port ?? DEFAULT_PORT,
    );
    this.#last = { address, port: listener.port };
    this.#open = { host, listener, changed, timer: setInterval(() => void this.#follow(), NETWORK_CHECK_MS) };
    void this.#checkProfile(this.#open);
  }

  async close(): Promise<void> {
    const open = this.#open;
    if (!open) return;
    this.#open = null;
    clearInterval(open.timer);
    await open.listener.close();
  }

  /** The link for the address listened on, then for the others the DM may choose. On the loopback address no phone can reach the table: none. */
  get joinUrls(): string[] {
    if (!this.#open) return [];
    const { host, listener } = this.#open;
    if (listener.address === LOOPBACK) return [];
    const others = lanAddresses().filter((a) => a !== listener.address);
    return [listener.address, ...others].map((address) => joinUrl(`http://${address}:${listener.port}/`, host.joinPayload()));
  }

  get publicNetwork(): boolean {
    return this.#open !== null && this.#options.network.warns;
  }

  /** Moves the table to another of this machine's addresses. */
  async listenOn(address: unknown): Promise<void> {
    if (typeof address !== 'string' || !lanAddresses().includes(address)) throw new Error('not an address of this PC');
    const open = this.#open;
    if (!open) return;
    await this.#moveTo(open, address);
    open.changed();
    await this.#checkProfile(open);
  }

  trustNetwork(): void {
    this.#options.network.trust();
    this.#open?.changed();
  }

  async #moveTo({ listener }: Open, address: string): Promise<void> {
    await listener.moveTo(address);
    this.#last = { address, port: listener.port };
  }

  /** A network gone or joined: the table moves to an address the machine still has, and the DM sees the new QR. */
  async #follow(): Promise<void> {
    const open = this.#open;
    if (!open) return;
    const found = lanAddresses();
    const seen = found.join(' ');
    if (!found.includes(open.listener.address)) {
      try {
        await this.#moveTo(open, found[0] ?? LOOPBACK);
      } catch {
        // Tried again at the next check.
        return;
      }
    }
    this.#checks = (this.#checks + 1) % PROFILE_EVERY;
    const changed = seen !== this.#addresses;
    if (changed) {
      this.#addresses = seen;
      open.changed();
    }
    if (changed || this.#checks === 0) await this.#checkProfile(open);
  }

  async #checkProfile(open: Open): Promise<void> {
    if (await this.#options.network.check(open.listener.address)) open.changed();
  }
}
