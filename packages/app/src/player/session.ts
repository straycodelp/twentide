// The phone's connection to its table: connects, reconnects with a growing delay, and tells the screen.
import {
  ClientError,
  newClientState,
  packsOf,
  signingKeyFromSeed,
  TableClient,
  type ClientState,
  type Clock,
  type Connection,
  type Random,
  utf8Decode,
} from '@twentide/core';
import { loadContent, type Content } from '../content.ts';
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
  readonly #store: DeviceStore;
  #content: Content | null = null;
  /** The hashes the loaded content was built from. */
  #contentKey = '';
  #contentError = false;
  #loading: Promise<void> | null = null;
  #stale = false;

  private constructor(client: TableClient, ports: SessionPorts, store: DeviceStore) {
    this.client = client;
    this.#ports = ports;
    this.#store = store;
    client.onChange(() => {
      this.#changed();
      void this.#refreshContent();
    });
  }

  static async open(
    store: DeviceStore,
    joined: { readonly invitation: Invitation, readonly name: string },
    options: { readonly ports?: SessionPorts } = {},
  ): Promise<PlayerSession> {
    const { invitation, name } = joined;
    const { ports = { clock: browserClock, random: browserRandom, connect: () => connectTable() } } = options;
    const stored = await store.client(invitation.campaign.id);
    // A QR scanned now names the table to reach; the authority's lease still has to vouch for it.
    const saved: ClientState = stored ? { ...stored, table: invitation.table } : newClientState(invitation.campaign.id, invitation.table);
    let session: PlayerSession | null = null;
    const client = new TableClient(saved, {
      key: signingKeyFromSeed(await store.seed()),
      random: ports.random,
      clock: ports.clock,
      secret: invitation.secret,
      ...(name ? { name } : {}),
      predict: (view, command) => session?.content?.predict(view, command) ?? { kind: 'sent' },
      packs: store,
      save: (state) => store.saveClient(state),
    });
    session = new PlayerSession(client, ports, store);
    await client.forgetOthersIfStale();
    await session.#refreshContent();
    void session.connect();
    return session;
  }

  get status(): Status {
    return this.#status;
  }

  /** Null until every pack of the campaign has arrived. */
  get content(): Content | null {
    return this.#content;
  }

  /** The content cannot be shown: a pack failed to arrive or to load. */
  get contentFailed(): boolean {
    return this.#contentError || this.client.failedPacks.length > 0;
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

  /** Loads the content once every pack of the view is stored; runs once at a time. */
  #refreshContent(): Promise<void> {
    this.#stale = true;
    this.#loading ??= this.#loadContent().finally(() => {
      this.#loading = null;
    });
    return this.#loading;
  }

  async #loadContent(): Promise<void> {
    while (this.#stale) {
      this.#stale = false;
      const view = this.client.view;
      if (!view) continue;
      const hashes = packsOf(view).toSorted();
      const key = hashes.join(' ');
      if (key === this.#contentKey) continue;
      try {
        const files = await Promise.all(hashes.map((hash) => this.#store.getPack(hash)));
        if (files.some((file) => file === null)) continue;
        this.#content = loadContent(files.map((file) => JSON.parse(utf8Decode(file as Uint8Array)) as unknown));
        this.#contentError = false;
      } catch {
        this.#content = null;
        this.#contentError = true;
      }
      this.#contentKey = key;
      this.client.refreshShown();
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
