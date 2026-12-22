// The DM's side of one campaign: its database, its table and the DM's device, behind the calls of bridge.ts.
// Whoever runs it brings the screens and what belongs to the machine: see DeskOptions.
import { existsSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { commandKey, type AnyPack, type CommandKey, type HistoryEntry, type LogPoint, type RemovedMonster, type TableClient } from '@twentide/core';
import { BackupFolder } from './backup-folder.ts';
import { BACKUP_SUFFIX, backupBeforeUpdate, backupName, inspectBackup, prepareRestore, writeBackup } from './backup.ts';
import type { DeskSnapshot, LoadedPack, PickedBackup, PickedPack } from './bridge.ts';
import { createCampaign, readCampaign } from './campaign.ts';
import { cleanName, fileSize, fileStamp, openStorage, outboxOf, whenAnswered, whenView } from './desk-helpers.ts';
import { openDm, startCampaign } from './dm.ts';
import { Host } from './host.ts';
import { systemClock, systemRandom } from './node-ports.ts';
import { AddPackError, type CheckedPack, type PackFile } from './packs.ts';
import type { KeySealer } from './sealer.ts';
import type { SqliteStorage } from './storage.ts';

/** The files and folders the DM chooses; null when they cancel. */
export interface DeskFiles {
  pickPack(): Promise<string | null>
  pickBackup(): Promise<string | null>
  /** Where to write a backup, proposing a file name. */
  saveBackup(suggestedName: string): Promise<string | null>
  pickBackupFolder(): Promise<string | null>
}

/** How the devices of the players reach the open table. */
export interface Reach {
  /** Takes the devices to `host` until `close`; `changed` when what is below does. */
  open(host: Host, changed: () => void): Promise<void>
  /** After the table stopped. Does nothing when it is not open. */
  close(): Promise<void>
  /** The links to show as QR, the one in use first. */
  readonly joinUrls: readonly string[]
  /** The table is on a network the DM should be warned about. */
  readonly publicNetwork: boolean
}

/** A command from screens that may ask again: its id, and what they showed when the DM gave it. */
export interface AskedAs {
  readonly nonce: string
  readonly campaign: string
  readonly base: LogPoint
}

export interface DeskOptions {
  /** The folder of the campaign's database, which exists. */
  readonly dir: string
  readonly sealer: KeySealer
  /** The packs the program brings. */
  readonly packs: readonly PackFile[]
  /** Version of this program. */
  readonly code: string
  readonly files: DeskFiles
  readonly reach: Reach
  /** The invitation is a link that lasts, not the QR of an open table. */
  readonly lastingInvitation?: boolean
  /** Keeps the machine from sleeping while a table is open; returns what lets it again. */
  keepAwake(): () => void
  /** The snapshot changed. */
  changed(): void
}

export class Desk {
  readonly #options: DeskOptions;
  #storage: SqliteStorage | null = null;
  /** Why there is no storage. */
  #unusable: 'damaged' | 'newer' = 'damaged';
  readonly #dbPath: string;
  readonly #backups: BackupFolder;
  /** Why the campaign did not open; the DM may try again or restore. */
  #failure: string | null = null;
  #picked: { readonly path: string, readonly newKeys: boolean } | null = null;
  #pickedPack: CheckedPack | null = null;
  /** The table is closing to open again: nothing is told meanwhile. */
  #reopening = false;
  #host: Host | null = null;
  #dm: TableClient | null = null;
  #letSleep: (() => void) | null = null;

  constructor(options: DeskOptions) {
    this.#options = options;
    this.#dbPath = join(options.dir, 'campaign.db');
    this.#backups = new BackupFolder(options.dir, () => this.#storage, () => this.#changed());
  }

  get isOpen(): boolean {
    return this.#host !== null;
  }

  /** Opens the database, and the table when it holds a campaign. */
  async start(): Promise<void> {
    await this.#openDatabase();
    if (this.#storage && (await readCampaign(this.#storage))) await this.#tryOpen();
    this.#backups.start();
  }

  /** Writes what is left to back up, then lets go of the table and the database. */
  async stop(): Promise<void> {
    this.#backups.stop();
    await this.#backups.run();
    await this.#close();
  }

  snapshot(): DeskSnapshot {
    const host = this.#host;
    const dm = this.#dm;
    const backup = this.#backups.status;
    if (!host || !dm) {
      const phase = this.#failure ? 'failed' : this.#storage ? 'new' : this.#unusable;
      const failure = this.#failure ? { detail: this.#failure, folder: this.#options.dir } : null;
      return { phase, failure, campaign: null, joinUrls: [], view: null, outbox: [], waiting: [], alerts: { attempts: 0, collisions: 0, suspicious: false }, publicNetwork: false, backup, packs: [], unreadablePacks: [], skippedContent: [] };
    }
    return {
      phase: 'open',
      failure: null,
      campaign: { id: host.record.id, name: host.record.name },
      joinUrls: this.#options.reach.joinUrls,
      view: dm.view,
      outbox: outboxOf(dm),
      waiting: host.gateway.waiting,
      alerts: host.gateway.alerts,
      publicNetwork: this.#options.reach.publicNetwork,
      backup,
      packs: this.#loadedPacks(host),
      unreadablePacks: host.unreadable,
      skippedContent: host.skipped,
    };
  }

  async create(input: unknown): Promise<void> {
    if (this.#host) throw new Error('a campaign is already open');
    const { name, dmName } = (input ?? {}) as { name?: unknown, dmName?: unknown };
    const campaignName = cleanName(name, 'the campaign name');
    const dm = cleanName(dmName, "the DM's name");
    await createCampaign(this.#requireStorage(), { name: campaignName, random: systemRandom, now: new Date(), sealer: this.#options.sealer });
    const opened = await this.#open();
    await whenView(opened.dm);
    await startCampaign(opened.dm, opened.host, dm);
  }

  async submit(type: unknown, args: unknown, as?: AskedAs): Promise<CommandKey> {
    if (!this.#dm || !this.#host) throw new Error('no campaign is open');
    if (as && as.campaign !== this.#host.record.id) throw new Error('the campaign was replaced');
    if (typeof type !== 'string' || typeof args !== 'object' || args === null || Array.isArray(args)) throw new Error('a command is a type and its arguments');
    // Only adding a pack sets the packs: the table must hold the bytes it pins.
    if (type === 'setPacks') throw new Error('packs are changed in the campaign settings');
    return commandKey(await this.#dm.submit(type, args as Record<string, unknown>, as && { nonce: as.nonce, base: as.base }));
  }

  refuse(key: unknown): void {
    if (typeof key !== 'string') throw new Error('a device key is a string');
    this.#host?.gateway.refuse(key);
  }

  /** Replaces the invitation: the links given until now admit nobody new. */
  async newInvitation(): Promise<void> {
    if (!this.#host) throw new Error('no campaign is open');
    await this.#host.newInvitation();
  }

  async retry(): Promise<void> {
    if (this.#host || !this.#failure) throw new Error('there is nothing to try again');
    await this.#tryOpen();
    this.#changed();
  }

  async history(): Promise<HistoryEntry[]> {
    return (await this.#host?.history()) ?? [];
  }

  async removedMonsters(): Promise<RemovedMonster[]> {
    return (await this.#host?.removedMonsters()) ?? [];
  }

  packs(): unknown[] {
    return (this.#host?.files ?? this.#options.packs).map((f) => f.json);
  }

  async pickPack(): Promise<PickedPack | null> {
    this.#pickedPack = null;
    const path = await this.#options.files.pickPack();
    if (!path) return null;
    if (!this.#host) throw new Error('no campaign is open');
    try {
      const checked = await this.#host.checkPack(path);
      this.#pickedPack = checked;
      const { title, version, entries, visibility } = checked.pack;
      return { problem: null, title, version, entries: Object.keys(entries).length, visibility, replaces: checked.replaces };
    } catch (error) {
      if (error instanceof AddPackError) return { problem: error.problem, detail: error.problem === 'notPack' ? `${basename(path)}, ${fileSize(path)} bytes. ${error.detail}` : error.detail };
      throw error;
    }
  }

  async addPack(): Promise<void> {
    const checked = this.#pickedPack;
    const host = this.#host;
    const dm = this.#dm;
    if (!checked || !host || !dm) throw new Error('no pack was picked');
    this.#pickedPack = null;
    await this.#setPacks(dm, await host.keepPack(checked));
    await this.#reopen();
  }

  async removePack(id: unknown): Promise<string | null> {
    const host = this.#host;
    const dm = this.#dm;
    if (!host || !dm || typeof id !== 'string' || !(id in host.packs)) throw new Error('no such pack');
    let args;
    try {
      args = host.withoutPack(id);
    } catch (error) {
      if (error instanceof AddPackError && error.problem === 'required') return error.detail;
      throw error;
    }
    await this.#setPacks(dm, args);
    await host.dropPack(id);
    await this.#reopen();
    return null;
  }

  async chooseBackupFolder(): Promise<void> {
    const folder = await this.#options.files.pickBackupFolder();
    if (folder) await this.#backups.setFolder(folder);
  }

  async backupNow(): Promise<boolean> {
    const storage = this.#requireStorage();
    const record = await readCampaign(storage);
    if (!record) throw new Error('no campaign is open');
    const path = await this.#options.files.saveBackup(backupName(record, new Date()));
    if (!path) return false;
    writeBackup(storage, path);
    return true;
  }

  async pickBackup(): Promise<PickedBackup | null> {
    this.#picked = null;
    const path = await this.#options.files.pickBackup();
    if (!path) return null;
    const { name, lastChange, keysOpen } = await inspectBackup(path, this.#options.sealer);
    this.#picked = { path, newKeys: !keysOpen };
    return { name, lastChange, newKeys: !keysOpen };
  }

  /** The database replaced is kept beside it, so a restore can itself be undone. */
  async restoreBackup(): Promise<void> {
    if (!this.#storage && this.#unusable === 'newer') throw new Error('the campaign was saved by a newer program');
    const picked = this.#picked;
    if (!picked) throw new Error('no backup was picked');
    const { path, newKeys } = picked;
    const { dir, sealer } = this.#options;
    // What the DM confirmed is what is done: new keys send every phone back to the QR.
    if ((await inspectBackup(path, sealer)).keysOpen === newKeys) throw new Error('the keys of this backup have changed since it was picked: pick it again');
    this.#picked = null;
    const putInPlace = await prepareRestore(path, this.#dbPath, newKeys ? { random: systemRandom, now: new Date(), sealer } : null);
    const storage = this.#storage;
    const damaged = !storage;
    if (storage && (await readCampaign(storage))) writeBackup(storage, join(dir, `before-restore_${fileStamp()}${BACKUP_SUFFIX}`));
    // With new keys the phones do not find this table again by themselves.
    await this.#close(newKeys ? 'closed' : undefined);
    if (damaged && existsSync(this.#dbPath)) renameSync(this.#dbPath, join(dir, `damaged_${fileStamp()}.db`));
    putInPlace();
    await this.#openDatabase();
    await this.#tryOpen();
    this.#changed();
  }

  async #openDatabase(): Promise<void> {
    const opened = await openStorage(this.#dbPath);
    this.#storage = typeof opened === 'string' ? null : opened;
    if (typeof opened === 'string') this.#unusable = opened;
  }

  async #open(): Promise<{ readonly host: Host, readonly dm: TableClient }> {
    try {
      return await this.#openTable();
    } catch (error) {
      await this.#closeTable();
      throw error;
    }
  }

  async #openTable(): Promise<{ readonly host: Host, readonly dm: TableClient }> {
    const storage = this.#requireStorage();
    const { dir, packs, sealer, code, reach, keepAwake, lastingInvitation = false } = this.#options;
    await backupBeforeUpdate(storage, dir);
    const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer, code, lastingInvitation, invitationChanged: () => this.#changed() });
    // Held from here, so that what fails next still stops it.
    this.#host = host;
    await reach.open(host, () => this.#changed());
    const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
    this.#dm = dm;
    dm.onChange(() => this.#changed());
    host.gateway.onWaiting(() => this.#changed());
    // The table must keep answering while the DM's machine sits idle through the session.
    this.#letSleep = keepAwake();
    return { host, dm };
  }

  /** Opens the table, or keeps why it could not: nothing on disk is taken away. */
  async #tryOpen(): Promise<TableClient | null> {
    this.#failure = null;
    try {
      return (await this.#open()).dm;
    } catch (error) {
      console.error(error);
      this.#failure = error instanceof Error ? error.message : String(error);
      return null;
    }
  }

  #requireStorage(): SqliteStorage {
    if (!this.#storage) throw new Error('the campaign database cannot be read');
    return this.#storage;
  }

  /** Stops the table and lets go of the database. */
  async #close(reason?: 'closed'): Promise<void> {
    await this.#closeTable(reason);
    this.#storage?.close();
    this.#storage = null;
  }

  async #closeTable(reason?: 'closed'): Promise<void> {
    this.#letSleep?.();
    this.#letSleep = null;
    const dm = this.#dm;
    const host = this.#host;
    this.#dm = null;
    this.#host = null;
    await dm?.close().catch(() => {});
    await host?.stop(reason).catch(() => {});
    await this.#options.reach.close();
  }

  async #setPacks(dm: TableClient, args: Readonly<Record<string, unknown>>): Promise<void> {
    const key = commandKey(await dm.submit('setPacks', { ...args }));
    if (!(await whenAnswered(dm, key))) throw new Error('the table refused the change of packs');
  }

  /** Reopens the table: the next epoch validates with the packs now recorded. */
  async #reopen(): Promise<void> {
    this.#reopening = true;
    try {
      await this.#closeTable();
      const dm = await this.#tryOpen();
      if (dm) await whenView(dm);
    } finally {
      this.#reopening = false;
    }
    this.#changed();
  }

  #loadedPacks(host: Host): LoadedPack[] {
    const builtIn = new Set(this.#options.packs.map((f) => f.id));
    return host.files.map((f) => {
      const { title, version } = f.json as AnyPack;
      return { id: f.id, hash: host.packs[f.id] ?? '', title, version, added: !builtIn.has(f.id) };
    });
  }

  #changed(): void {
    if (!this.#reopening) this.#options.changed();
  }
}
