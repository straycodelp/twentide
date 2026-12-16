// The phone's connection to its table: connects, reconnects with a growing delay, and tells the screen.
import {
  ClientError,
  newClientState,
  signingKeyFromSeed,
  TableClient,
  type ClientState,
  type Clock,
  type Connection,
  type Predictor,
  type Random,
} from '@twentide/core';
import { browserClock, browserRandom, connectTable } from './browser-ports.ts';
import type { DeviceStore } from './device-store.ts';
import type { Invitation } from './join.ts';

export type Status = 'connecting' | 'online' | 'offline' | 'refused' | 'expired' | 'wrongTable' | 'elsewhere';

const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 10_000;

export interface SessionPorts {
  readonly clock: Clock
  readonly random: Random
  readonly connect: () => Promise<Connection>
}

export class PlayerSession {
  readonly client: TableClient;
  readonly #ports: SessionPorts;
  readonly #listeners = new Set<() => void>();
  #status: Status = 'connecting';
  #delay = RETRY_MIN_MS;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #stopped = false;
  #busy = false;
  #version = 0;

  private constructor(client: TableClient, ports: SessionPorts) {
    this.client = client;
    this.#ports = ports;
    client.onChange(() => this.#changed());
  }

  static async open(
    store: DeviceStore,
    joined: { readonly invitation: Invitation, readonly name: string },
    options: { readonly ports?: SessionPorts, readonly predict?: Predictor } = {},
  ): Promise<PlayerSession> {
    const { invitation, name } = joined;
    const { predict, ports = { clock: browserClock, random: browserRandom, connect: () => connectTable() } } = options;
    const stored = await store.client(invitation.campaign.id);
    // A QR scanned now names the table to reach; the authority's lease still has to vouch for it.
    const saved: ClientState = stored ? { ...stored, table: invitation.table } : newClientState(invitation.campaign.id, invitation.table);
    const client = new TableClient(saved, {
      key: signingKeyFromSeed(await store.seed()),
      random: ports.random,
      clock: ports.clock,
      secret: invitation.secret,
      ...(name ? { name } : {}),
      ...(predict ? { predict } : {}),
      save: (state) => store.saveClient(state),
    });
    const session = new PlayerSession(client, ports);
    await client.forgetOthersIfStale();
    void session.connect();
    return session;
  }

  get status(): Status {
    return this.#status;
  }

  /** Changes on every update; for `useSyncExternalStore`. */
  get version(): number {
    return this.#version;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  async connect(): Promise<void> {
    if (this.#stopped || this.#busy || this.client.connected) return;
    this.#busy = true;
    this.#clearTimer();
    this.#set('connecting');
    try {
      await this.client.connect(await this.#ports.connect());
      // Stopped while connecting: this session must not stay on the table.
      if (this.#stopped) {
        await this.client.close();
        return;
      }
      this.#delay = RETRY_MIN_MS;
      this.#set('online');
    } catch (error) {
      if (error instanceof ClientError && error.code === 'refused') this.#set('refused');
      else if (error instanceof ClientError && error.code === 'table') this.#set('wrongTable');
      else this.#retryLater();
    } finally {
      this.#busy = false;
    }
  }

  /** A device the DM refused or did not answer in time, or that found no room, never asks again by itself; any other lost connection is tried again. */
  #changed(): void {
    if (this.#status === 'online' && !this.client.connected && !this.#stopped) {
      const { closedBy } = this.client;
      if (closedBy === 'refused' || closedBy === 'expired') this.#set(closedBy);
      else this.#retryLater();
      return;
    }
    this.#bump();
  }

  #retryLater(): void {
    this.#set('offline');
    void this.client.forgetOthersIfStale();
    this.#clearTimer();
    this.#timer = setTimeout(() => void this.connect(), this.#delay);
    this.#delay = Math.min(RETRY_MAX_MS, this.#delay * 2);
  }

  /** Another tab took over: two connections of one device would keep replacing each other. */
  yieldTab(): void {
    this.#stopped = true;
    this.#clearTimer();
    this.#set('elsewhere');
    void this.client.close();
  }

  takeTab(): void {
    this.#stopped = false;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    this.#clearTimer();
    await this.client.close();
  }

  #clearTimer(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #set(status: Status): void {
    this.#status = status;
    this.#bump();
  }

  #bump(): void {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }
}
