// Whether the table listens on a network the DM does not control:
// Windows calls it public and the DM has not said they trust it.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface NetworkProfile {
  readonly name: string
  readonly category: string
}

/** The network an address of this PC is on, or null when the system does not say. */
export type ProfileOf = (address: string) => Promise<NetworkProfile | null>;

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
const TIMEOUT_MS = 10_000;

export const windowsProfile: ProfileOf = (address) =>
  new Promise((done) => {
    if (process.platform !== 'win32' || !IPV4.test(address)) return done(null);
    // The address is checked above: it is the only variable part of the script.
    const script = [
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
      `$p=Get-NetConnectionProfile -InterfaceIndex (Get-NetIPAddress -IPAddress '${address}' -ErrorAction Stop).InterfaceIndex -ErrorAction Stop`,
      '@{name="$($p.Name)";category="$($p.NetworkCategory)"} | ConvertTo-Json -Compress',
    ].join(';');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: TIMEOUT_MS, windowsHide: true }, (error, out) => {
      if (error) return done(null);
      try {
        const { name, category } = JSON.parse(out) as { name?: unknown, category?: unknown };
        done(typeof name === 'string' && typeof category === 'string' ? { name, category } : null);
      } catch {
        done(null);
      }
    });
  });

function readTrusted(path: string): string[] {
  try {
    const { trusted } = JSON.parse(readFileSync(path, 'utf8')) as { trusted?: unknown };
    return Array.isArray(trusted) ? trusted.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export class NetworkWatch {
  readonly #path: string;
  readonly #profileOf: ProfileOf;
  #trusted: readonly string[];
  #profile: NetworkProfile | null = null;

  constructor(dir: string, profileOf: ProfileOf = windowsProfile) {
    this.#path = join(dir, 'network.json');
    this.#profileOf = profileOf;
    this.#trusted = readTrusted(this.#path);
  }

  get warns(): boolean {
    return this.#profile?.category === 'Public' && !this.#trusted.includes(this.#profile.name);
  }

  /** Looks at the network of `address`; true when whether to warn changed. */
  async check(address: string): Promise<boolean> {
    const before = this.warns;
    this.#profile = await this.#profileOf(address);
    return this.warns !== before;
  }

  /** The DM trusts the network looked at last. */
  trust(): void {
    if (!this.#profile || this.#trusted.includes(this.#profile.name)) return;
    this.#trusted = [...this.#trusted, this.#profile.name];
    writeFileSync(this.#path, JSON.stringify({ trusted: this.#trusted }, null, 2));
  }
}
