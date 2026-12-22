// The HTTP server of one table, on one address at a time.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHttpServer, type HttpOptions } from './http.ts';

function bind(server: Server, address: string, port: number): Promise<Server> {
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, address, () => {
      server.off('error', fail);
      done(server);
    });
  });
}

async function shut(server: Server): Promise<void> {
  const closed = new Promise<void>((done) => server.close(() => done()));
  server.closeAllConnections();
  await closed;
}

export class Listener {
  readonly #options: HttpOptions;
  readonly port: number;
  #server: Server;
  #address: string;
  #closed = false;
  /** Servers replaced by another address, kept so that their connections can be closed. */
  readonly #retired = new Set<Server>();

  private constructor(options: HttpOptions, server: Server, address: string) {
    this.#options = options;
    this.#server = server;
    this.#address = address;
    this.port = (server.address() as AddressInfo).port;
  }

  /** Listens on `address` alone, so other networks the machine is on reach nothing. Port 0 takes a free one. */
  static async open(options: HttpOptions, address: string, port: number): Promise<Listener> {
    return new Listener(options, await bind(createHttpServer(options), address, port), address);
  }

  get address(): string {
    return this.#address;
  }

  /**
   * Listens on `address` instead, on the same port, so the QR changes only its host. Connections already open stay;
   * the previous address accepts no new one.
   */
  async moveTo(address: string): Promise<void> {
    if (address === this.#address) return;
    const next = await bind(createHttpServer(this.#options), address, this.port);
    if (this.#closed) return shut(next);
    const previous = this.#server;
    this.#server = next;
    this.#address = address;
    this.#retired.add(previous);
    previous.close(() => this.#retired.delete(previous));
  }

  /** Ends every connection, those of the previous addresses too. */
  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all([this.#server, ...this.#retired].map(shut));
  }
}
