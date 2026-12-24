// The DM's side of one campaign: its database, its table and the DM's device, behind the calls of bridge.ts.
// Whoever runs it brings the screens and what belongs to the machine: see DeskOptions.
import { existsSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { commandKey, toBase64Url, type AnyPack, type CommandKey, type DropCode, type HistoryEntry, type LogPoint, type PersonId, type RemovedMonster, type TableClient } from '@twentide/core';
import { BackupFolder } from './backup-folder.ts';
import { BACKUP_SUFFIX, backupBeforeUpdate, backupName, inspectBackup, prepareRestore, rotateReplaced, writeBackup, type BackupInfo } from './backup.ts';
import type { DeskSnapshot, LoadedPack, MemberDevice, PickedBackup, PickedPack } from './bridge.ts';
import { createCampaign, readCampaign } from './campaign.ts';
import { cleanName, fileSize, fileStamp, openStorage, outboxOf, whenAnswered, whenView } from './desk-helpers.ts';
import { openDm, startCampaign } from './dm.ts';
import { Host } from './host.ts';
import { systemClock, systemRandom } from './node-ports.ts';
import { forgetMoved, movedMark, keepMoved, type Moved } from './moved.ts';
import { doneEntry, isDone, onlyDone } from './operations.ts';
import { aboutOf, addedHashes, AddPackError, checkPackFile, idleNames, type CheckedPack, type PackFile } from './packs.ts';
import { Picks } from './picks.ts';
import type { KeySealer } from './sealer.ts';
import type { SqliteStorage } from './storage.ts';
import { NO_TERMS, type Terms } from './terms.ts';

/** The files and folders the DM chooses; null when they cancel. */
export interface DeskFiles {
  pickPack(): Promise<string | null>
  pickBackup(): Promise<string | null>
  /** Where to write a backup, proposing a file name. */
  saveBackup(suggestedName: string): Promise<string | null>
  pickBackupFolder(): Promise<string | null>
  /** A backup picked is not needed any more. */
  release?(path: string): void
}

/** A pack file to check: the name to call it by, and what checks it when not this process. */
export interface PackToCheck {
  readonly name?: string
  readonly check?: typeof checkPackFile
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
  readonly restored: string | null
}

/** Where the campaign says which restore it comes from. */
const RESTORED_KEY = 'restored';
const RESTORED_BYTES = 16;
/** How long stopping waits for the change being made: less than the service waits for a campaign's process. */
const STOP_WAIT_MS = 10_000;
/** The devices a player may have before a new one waits for the DM, also when it is known to be theirs. */
export const KNOWN_DEVICES_MAX = 10;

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
  /** How many of the campaigns replaced by a restore are kept; all of them unless told. At least one. */
  readonly replacedKept?: number
  /** Told how many were taken away. */
  readonly replacedDropped?: (count: number) => void
  /** What the campaign may do, until `setTerms`; everything unless told. */
  readonly terms?: Terms
  /** A command the terms do not allow was not taken. */
  readonly refused?: (command: string, code: DropCode) => void
  /** Keeps the machine from sleeping while a table is open; returns what lets it again. */
  keepAwake(): () => void
  /** The snapshot changed. */
  changed(): void
  /** Who the players are: at every opening of the table, and each time one comes or goes. */
  players?(players: readonly PersonId[]): void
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
  /** The campaign was taken to a server, and is not opened here. */
  #moved: Moved | null = null;
  readonly #backupPicks = new Picks<{ readonly path: string, readonly newKeys: boolean }>('backup', ({ path }) => this.#options.files.release?.(path));
  /** With the table each was checked against. */
  readonly #packPicks = new Picks<{ readonly checked: CheckedPack, readonly host: Host }>('pack');
  #restored: string | null = null;
  /** The last of the changes to the campaign, which are made one at a time. */
  #changing: Promise<unknown> = Promise.resolve();
  #stopping = false;
  /** What is shown while the table closes, to open again or to stay closed: the state before. */
  #before: DeskSnapshot | null = null;
  #host: Host | null = null;
  #dm: TableClient | null = null;
  #letSleep: (() => void) | null = null;
  #terms: Terms;

  constructor(options: DeskOptions) {
    this.#options = options;
    this.#terms = options.terms ?? NO_TERMS;
    this.#dbPath = join(options.dir, 'campaign.db');
    this.#backups = new BackupFolder(options.dir, () => this.#storage, () => this.#changed());
  }

  get isOpen(): boolean {
    return this.#host !== null;
  }

  /** The open campaign's name, or null. */
  get campaignName(): string | null {
    return this.#host?.record.name ?? null;
  }

  /** From now on the campaign may do this; the table stays open. */
  setTerms(terms: Terms): void {
    this.#terms = terms;
    this.#changed();
  }

  /** Opens the database, and the table when it holds a campaign that was not taken elsewhere. */
  async start(): Promise<void> {
    await this.#openDatabase();
    const record = this.#storage && (await readCampaign(this.#storage));
    if (record) this.#moved = movedMark(this.#options.dir, record);
    if (record && !this.#moved) await this.#tryOpen();
    this.#backups.start();
  }

  /** Writes what is left to back up, then lets go of the table and the database. */
  async stop(): Promise<void> {
    this.#stopping = true;
    let late: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.#changing, new Promise((done) => (late = setTimeout(done, STOP_WAIT_MS)))]);
    clearTimeout(late);
    this.#backups.stop();
    await this.#backups.run();
    await this.#close();
  }

  snapshot(): DeskSnapshot {
    return this.#before ?? this.#now();
  }

  #now(): DeskSnapshot {
    const host = this.#host;
    const dm = this.#dm;
    const backup = this.#backups.status;
    if (!host || !dm) {
      const phase = this.#failure ? 'failed' : this.#moved ? 'moved' : this.#storage ? 'new' : this.#unusable;
      const failure = this.#failure ? { detail: this.#failure, folder: this.#options.dir } : null;
      return { phase, failure, moved: this.#moved && { name: this.#moved.name, at: this.#moved.at }, campaign: null, restored: this.#restored, joinUrls: [], view: null, outbox: [], waiting: [], alerts: { attempts: 0, collisions: 0, suspicious: false }, publicNetwork: false, backup, packs: [], unreadablePacks: [], skippedContent: [], readOnly: this.#terms.readOnly };
    }
    return {
      phase: 'open',
      failure: null,
      moved: null,
      campaign: { id: host.record.id, name: host.record.name },
      restored: this.#restored,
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
      readOnly: this.#terms.readOnly,
    };
  }

  create(input: unknown): Promise<void> {
    return this.#change(() => this.#create(input));
  }

  async #create(input: unknown): Promise<void> {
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
    // After a restore a command given before it would undo a part of it.
    if (as && (as.campaign !== this.#host.record.id || as.restored !== this.#restored)) throw new Error('the campaign was replaced');
    if (typeof type !== 'string' || typeof args !== 'object' || args === null || Array.isArray(args)) throw new Error('a command is a type and its arguments');
    // Only adding a pack sets the packs: the table must hold the bytes it pins.
    if (type === 'setPacks') throw new Error('packs are changed in the campaign settings');
    return commandKey(await this.#dm.submit(type, args as Record<string, unknown>, as && { nonce: as.nonce, base: as.base }));
  }

  refuse(key: unknown): void {
    if (typeof key !== 'string') throw new Error('a device key is a string');
    this.#host?.gateway.refuse(key);
  }

  /**
   * Admits a device known to be of `person` without asking the DM, as one of the DM's commands. False when it is for
   * the DM to say: they are not a player here, have many devices already, or had one revoked, whose browser may still be
   * signed in.
   */
  async admitKnown(device: string, person: PersonId): Promise<boolean> {
    const dm = this.#dm;
    const { members = {}, devices = {} } = this.#host?.table.state ?? {};
    if (!dm || !Object.hasOwn(members, person) || members[person]?.role !== 'player') return false;
    if (Object.values(devices).filter((d) => d.person === person && !d.revoked).length >= KNOWN_DEVICES_MAX) return false;
    if (await this.#host?.distrusts(person)) return false;
    return whenAnswered(dm, commandKey(await dm.submit('admitDevice', { device, person, via: 'account' })));
  }

  /** Replaces the invitation: the links given until now admit nobody new. Asked again as the same `operation`, it is done once. */
  newInvitation(operation?: string): Promise<void> {
    return this.#once(operation, async () => {
      if (!this.#host) throw new Error('no campaign is open');
      const storage = this.#requireStorage();
      const done = operation === undefined ? {} : await doneEntry(storage, operation);
      await this.#host.newInvitation(async (entries) => storage.putAll({ ...entries, ...done }));
    });
  }

  retry(): Promise<void> {
    return this.#change(async () => {
      if (this.#host || !this.#failure) throw new Error('there is nothing to try again');
      await this.#tryOpen();
      this.#changed();
    });
  }

  async devices(): Promise<MemberDevice[]> {
    return (await this.#host?.devices()) ?? [];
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
    const path = await this.#options.files.pickPack();
    return path ? this.checkPack(path) : null;
  }

  /** Checks the pack file at `path`, which is not needed after. */
  async checkPack(path: string, { name = basename(path), check = checkPackFile }: PackToCheck = {}): Promise<PickedPack> {
    const host = this.#host;
    if (!host) throw new Error('no campaign is open');
    try {
      const checked = await host.checkPack(path, check);
      const { title, version, entries, visibility } = checked.pack;
      return {
        problem: null, id: this.#packPicks.add({ checked, host }), title, version, entries: Object.keys(entries).length, visibility, replaces: checked.replaces,
        ...aboutOf(checked.pack), idle: idleNames(checked.pack, host.files),
      };
    } catch (error) {
      if (error instanceof AddPackError) return { problem: error.problem, detail: error.problem === 'notPack' ? `${name}, ${fileSize(path)} bytes. ${error.detail}` : error.detail };
      throw error;
    }
  }

  /** Asked again as the same `operation`, it is done once. */
  addPack(id: unknown, operation?: string): Promise<void> {
    return this.#once(operation, async () => {
      if (await this.#packsWereSet(operation)) return;
      this.#checkWritable();
      const { checked, host } = this.#packPicks.get(id);
      const dm = this.#dm;
      if (!dm || host !== this.#host) throw new Error('the packs changed since this one was picked: pick it again');
      await this.#setPacks(dm, await host.keepPack(checked), operation);
      this.#packPicks.delete(id);
      await this.#reopen();
      await this.#forgetPacks();
    });
  }

  /** Asked again as the same `operation`, it is done once. */
  async removePack(id: unknown, operation?: string): Promise<string | null> {
    let needed: string | null = null;
    await this.#once(operation, async () => {
      needed = await this.#removePack(id, operation);
    });
    return needed;
  }

  async #removePack(id: unknown, operation: string | undefined): Promise<string | null> {
    const host = this.#host;
    const dm = this.#dm;
    if (!host || !dm || typeof id !== 'string') throw new Error('no such pack');
    if (await this.#packsWereSet(operation)) {
      await host.dropPack(id);
      if (id in host.packs) await this.#reopen();
      await this.#forgetPacks();
      return null;
    }
    if (!(id in host.packs)) throw new Error('no such pack');
    if (this.#terms.readOnly !== 'space') this.#checkWritable();
    let args;
    try {
      args = host.withoutPack(id);
    } catch (error) {
      if (error instanceof AddPackError && error.problem === 'required') return error.detail;
      throw error;
    }
    await this.#setPacks(dm, args, operation);
    await host.dropPack(id);
    await this.#reopen();
    await this.#forgetPacks();
    return null;
  }

  /** Lets go of the bytes of the packs removed or replaced. One left by a failure here goes at the next change. */
  async #forgetPacks(): Promise<void> {
    if (!this.#host) return;
    try {
      const storage = this.#requireStorage();
      storage.keepPacks(await addedHashes(storage));
    } catch (error) {
      console.error('the packs no longer used were not taken away:', error);
    }
  }

  #checkWritable(): void {
    if (this.#terms.readOnly !== null) throw new Error('the campaign can only be read');
  }

  async chooseBackupFolder(): Promise<void> {
    const folder = await this.#options.files.pickBackupFolder();
    if (folder) await this.#backups.setFolder(folder);
  }

  async backupNow(): Promise<boolean> {
    const path = await this.#options.files.saveBackup(await this.backupName());
    if (!path) return false;
    await this.saveBackup(path);
    return true;
  }

  /** The name to give a backup made now. */
  async backupName(): Promise<string> {
    const record = await readCampaign(this.#requireStorage());
    if (!record) throw new Error('no campaign is open');
    return backupName(record, new Date());
  }

  saveBackup(path: string): Promise<void> {
    return this.#change(async () => writeBackup(this.#requireStorage(), path));
  }

  /** Saves a backup to take to a server. From then on the campaign opens here only with `openHere`. */
  async moveOut(): Promise<boolean> {
    if (!this.#host) throw new Error('no campaign is open');
    const path = await this.#options.files.saveBackup(await this.backupName());
    if (!path) return false;
    await this.#change(() => this.#moveOut(path));
    return true;
  }

  async #moveOut(path: string): Promise<void> {
    const record = this.#host?.record;
    if (!record) throw new Error('no campaign is open');
    await this.#quietly(async () => {
      // Closed first: nothing is played after what the backup holds.
      await this.#closeTable('closed');
      try {
        writeBackup(this.#requireStorage(), path);
        this.#moved = keepMoved(this.#options.dir, record, new Date());
      } catch (error) {
        await this.#tryOpen();
        throw error;
      }
    });
  }

  openHere(): Promise<void> {
    return this.#change(async () => {
      if (!this.#moved) throw new Error('the campaign was not taken elsewhere');
      this.#forgetMoved();
      await this.#tryOpen();
      this.#changed();
    });
  }

  #forgetMoved(): void {
    forgetMoved(this.#options.dir);
    this.#moved = null;
  }

  async pickBackup(): Promise<PickedBackup | null> {
    const path = await this.#options.files.pickBackup();
    return path ? this.checkBackup(path) : null;
  }

  /** Checks the backup at `path`, which is kept until it is released; `check` when it is not for this process to do. */
  async checkBackup(path: string, check: (path: string) => Promise<BackupInfo> = (at) => inspectBackup(at, this.#options.sealer)): Promise<PickedBackup> {
    const { name, lastChange, keysOpen } = await check(path);
    return { id: this.#backupPicks.add({ path, newKeys: !keysOpen }), name, lastChange, newKeys: !keysOpen };
  }

  /**
   * The database replaced is kept beside it, so a restore can itself be undone. Asked again as the same `operation`,
   * it is done once.
   */
  restoreBackup(id: unknown, operation?: string): Promise<void> {
    return this.#once(operation, () => this.#restore(id, operation));
  }

  async #restore(id: unknown, operation: string | undefined): Promise<void> {
    this.#checkWritable();
    if (!this.#storage && this.#unusable === 'newer') throw new Error('the campaign was saved by a newer program');
    const { path, newKeys } = this.#backupPicks.get(id);
    const { dir, sealer, replacedKept } = this.#options;
    // What the DM confirmed is what is done: new keys send every phone back to the QR.
    if ((await inspectBackup(path, sealer)).keysOpen === newKeys) throw new Error('the keys of this backup have changed since it was picked: pick it again');
    const storage = this.#storage;
    const done = operation === undefined ? {} : storage ? await doneEntry(storage, operation) : onlyDone(operation);
    const entries = { ...done, [RESTORED_KEY]: toBase64Url(await systemRandom.bytes(RESTORED_BYTES)) };
    const putInPlace = await prepareRestore(path, this.#dbPath, newKeys ? { random: systemRandom, now: new Date(), sealer } : null, entries);
    const damaged = !storage;
    if (storage && (await readCampaign(storage))) writeBackup(storage, join(dir, `before-restore_${fileStamp()}${BACKUP_SUFFIX}`));
    await this.#quietly(async () => {
      // With new keys the phones do not find this table again by themselves.
      await this.#close(newKeys ? 'closed' : undefined);
      if (damaged && existsSync(this.#dbPath)) renameSync(this.#dbPath, join(dir, `damaged_${fileStamp()}.db`));
      putInPlace();
      this.#backupPicks.delete(id);
      this.#forgetMoved();
      await this.#openDatabase();
      const dm = await this.#tryOpen();
      if (dm) await whenView(dm);
    });
    if (replacedKept !== undefined) this.#rotateReplaced(replacedKept);
  }

  /** The restore is done, whatever comes of this: one left goes at the next. */
  #rotateReplaced(kept: number): void {
    try {
      const dropped = rotateReplaced(this.#options.dir, kept);
      if (dropped > 0) this.#options.replacedDropped?.(dropped);
    } catch (error) {
      console.error('the campaigns replaced before were not taken away:', error);
    }
  }

  async #openDatabase(): Promise<void> {
    const opened = await openStorage(this.#dbPath);
    this.#storage = typeof opened === 'string' ? null : opened;
    if (typeof opened === 'string') this.#unusable = opened;
    this.#restored = ((await this.#storage?.get(RESTORED_KEY)) as string | null | undefined) ?? null;
  }

  /** Makes a change to the campaign, after those asked before it. */
  #change<T>(work: () => Promise<T>): Promise<T> {
    const made = this.#changing.then(() => {
      if (this.#stopping) throw new Error('the campaign is closing');
      return work();
    });
    this.#changing = made.catch(() => {});
    return made;
  }

  /** A change that is not made again once it is done, however many times the same `operation` is asked for. */
  #once(operation: string | undefined, work: () => Promise<void>): Promise<void> {
    return this.#change(async () => {
      if (operation === undefined) return work();
      if (this.#storage && (await isDone(this.#storage, operation))) return;
      await work();
    });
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
    const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer, code, lastingInvitation, terms: () => this.#terms, refused: (command, code) => this.#options.refused?.(command, code), invitationChanged: () => this.#changed(), players: (players) => this.#options.players?.(players) });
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

  /** The `operation` is the id of its command: the log says whether it was done. */
  async #setPacks(dm: TableClient, args: Readonly<Record<string, unknown>>, operation?: string): Promise<void> {
    const key = commandKey(await dm.submit('setPacks', { ...args }, operation === undefined ? {} : { nonce: operation }));
    if (!(await whenAnswered(dm, key))) throw new Error('the table refused the change of packs');
  }

  /** Whether the packs were already set by this `operation`, before the process ended. */
  async #packsWereSet(operation: string | undefined): Promise<boolean> {
    const dm = this.#dm;
    const given = operation === undefined ? undefined : dm?.state.outbox.find((e) => e.command.id.nonce === operation);
    return dm !== null && given !== undefined && whenAnswered(dm, commandKey(given.command));
  }

  /** Reopens the table: the next epoch validates with the packs now recorded. */
  async #reopen(): Promise<void> {
    await this.#quietly(async () => {
      await this.#closeTable();
      const dm = await this.#tryOpen();
      if (dm) await whenView(dm);
    });
  }

  /** Shows and tells what changed only once `work` is over. */
  async #quietly(work: () => Promise<void>): Promise<void> {
    this.#before = this.#now();
    try {
      await work();
    } finally {
      this.#before = null;
      this.#changed();
    }
  }

  #loadedPacks(host: Host): LoadedPack[] {
    const builtIn = new Set(this.#options.packs.map((f) => f.id));
    return host.files.map((f) => {
      const pack = f.json as AnyPack;
      return { id: f.id, hash: host.packs[f.id] ?? '', title: pack.title, version: pack.version, added: !builtIn.has(f.id), ...aboutOf(pack) };
    });
  }

  #changed(): void {
    if (!this.#before) this.#options.changed();
  }
}
