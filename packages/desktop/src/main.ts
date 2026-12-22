// The program on the DM's PC: the table and its LAN listener in the main process, the DM's device inside it,
// and the program's window, which reaches them only through bridge.ts.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, session, type IpcMainInvokeEvent } from 'electron';
import { commandKey, type CommandKey, type AnyPack, type TableClient } from '@twentide/core';
import {
  AddPackError,
  backupBeforeUpdate,
  BACKUP_SUFFIX,
  backupName,
  createCampaign,
  Host,
  inspectBackup,
  lanAddresses,
  LOOPBACK,
  NewerDatabaseError,
  openDm,
  readCampaign,
  prepareRestore,
  savedFormat,
  SqliteStorage,
  startCampaign,
  systemClock,
  systemRandom,
  writeBackup,
  type CheckedPack,
  type KeySealer,
  type PackFile,
} from '@twentide/server';
import { Backups } from './backups.ts';
import { NetworkWatch } from './network.ts';
import { devOrigin, isDevUrl, isProgramUrl } from './origin.ts';
import { Shell } from './shell.ts';
import { systemSealer } from './sealer.ts';
import { CHANNELS, type DeskSnapshot, type OutboxItem, type LoadedPack, type PickedBackup, type PickedPack } from './bridge.ts';

const here = import.meta.dirname;

const MAX_PORT = 65_535;

/** `TWENTIDE_PORT` moves the table off its default port (0 takes any free one); anything else is ignored. */
function portFromEnv(): { readonly port?: number } {
  const text = process.env['TWENTIDE_PORT'];
  const port = text === undefined || text === '' ? Number.NaN : Number(text);
  return Number.isInteger(port) && port >= 0 && port <= MAX_PORT ? { port } : {};
}
// Installed, the app and the packs are among the program's resources; from the repository, where they are built.
const APP_DIR = app.isPackaged ? join(process.resourcesPath, 'app') : resolve(here, '../../app/dist');
const APP_INDEX = join(APP_DIR, 'index.html');
const PACKS_DIR = app.isPackaged ? join(process.resourcesPath, 'packs') : resolve(here, '../../../packs/srd');
// Run from the repository with `npm run dev`, the page comes from the development server, with hot reload.
const DEV_ORIGIN = app.isPackaged ? null : devOrigin(process.env['TWENTIDE_DEV_URL']);
const PACK_PATHS = [join(PACKS_DIR, 'srd52-5.2.1-twentide.17.twentide.json')];
const NAME_MAX = 80;
/** How often the program looks for a change of network, to follow the PC's address. */
const NETWORK_CHECK_MS = 5000;
/** Looks at the network's category every so many checks: another network can give the same address. */
const PROFILE_EVERY = 12;
/** The name Windows files notifications under; the installer's `appId`. */
const APP_ID = 'app.twentide.desktop';
/** Closes the program already open, as its "Quit" does; for an installer that is about to replace it. */
const QUIT_SWITCH = '--quit';

function readPacks(): PackFile[] {
  return PACK_PATHS.map((path) => {
    const json = JSON.parse(readFileSync(path, 'utf8')) as { id: string, visibility: string };
    return { id: json.id, visibility: json.visibility, json };
  });
}

function cleanName(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new Error(`${what} is missing`);
  const name = value.trim();
  if (name.length === 0 || name.length > NAME_MAX) throw new Error(`${what} must be 1 to ${NAME_MAX} characters`);
  return name;
}

const outboxOf = (dm: TableClient): OutboxItem[] =>
  dm.state.outbox.map((e) => ({
    command: commandKey(e.command),
    type: e.command.type,
    status: e.dropped ? 'dropped' : (e.result?.status ?? 'sent'),
    ...(e.result?.reasons ? { reasons: e.result.reasons } : {}),
    ...(e.dropped ? { dropped: e.dropped } : {}),
  }));

function whenView(dm: TableClient): Promise<void> {
  if (dm.view) return Promise.resolve();
  return new Promise((done) => {
    const stop = dm.onChange(() => {
      if (dm.view) {
        stop();
        done();
      }
    });
  });
}

/** The table's answer to a command of this device. */
function whenAnswered(dm: TableClient, key: CommandKey): Promise<boolean> {
  const answer = (): boolean | null => {
    const entry = dm.state.outbox.find((e) => commandKey(e.command) === key);
    if (entry?.dropped) return false;
    return entry?.result ? entry.result.status === 'accepted' : null;
  };
  const known = answer();
  if (known !== null) return Promise.resolve(known);
  return new Promise((done) => {
    const stop = dm.onChange(() => {
      const accepted = answer();
      if (accepted === null) return;
      stop();
      done(accepted);
    });
  });
}

const fileStamp = (): string => new Date().toISOString().slice(0, 19).replaceAll(':', '');

/** The database, or why it cannot be used: `newer` when a newer program wrote it. */
async function openStorage(path: string): Promise<SqliteStorage | 'damaged' | 'newer'> {
  let storage: SqliteStorage | null = null;
  try {
    storage = new SqliteStorage(path);
    await readCampaign(storage);
    if ((await savedFormat(storage)) !== 'newer') return storage;
    storage.close();
    return 'newer';
  } catch (error) {
    storage?.close();
    return error instanceof NewerDatabaseError ? 'newer' : 'damaged';
  }
}

class Program {
  #storage: SqliteStorage | null = null;
  /** Why there is no storage. */
  #unusable: 'damaged' | 'newer' = 'damaged';
  readonly #dir: string;
  readonly #dbPath: string;
  readonly #backups: Backups;
  /** Why the campaign did not open; the window offers to try again or to restore. */
  #failure: string | null = null;
  #picked: { readonly path: string, readonly newKeys: boolean } | null = null;
  #pickedPack: CheckedPack | null = null;
  /** The table is closing to open again: nothing is told to the window meanwhile. */
  #reopening = false;
  readonly #sealer: KeySealer;
  readonly #packs = readPacks();
  #host: Host | null = null;
  #dm: TableClient | null = null;
  #window: BrowserWindow | null = null;
  #awake: number | null = null;
  #network: ReturnType<typeof setInterval> | null = null;
  #addresses = '';
  #quitting = false;
  readonly #watched: NetworkWatch;
  #checks = 0;
  readonly #shell = new Shell(
    () => this.#window,
    (tab) => {
      this.show();
      if (tab) this.#window?.webContents.send(CHANNELS.open, tab);
    },
    app.getLocale().startsWith('it') ? 'it' : 'en',
  );

  constructor(dir: string, sealer: KeySealer) {
    this.#dir = dir;
    this.#dbPath = join(dir, 'campaign.db');
    this.#sealer = sealer;
    this.#watched = new NetworkWatch(dir);
    this.#backups = new Backups(dir, () => this.#storage, () => this.#push());
  }

  async start(): Promise<void> {
    await this.#openDatabase();
    if (this.#storage && (await readCampaign(this.#storage))) await this.#tryOpen();
    this.#backups.start();
    this.#serveBridge();
    this.#shell.start();
    this.#showWindow();
  }

  async #openDatabase(): Promise<void> {
    const opened = await openStorage(this.#dbPath);
    this.#storage = typeof opened === 'string' ? null : opened;
    if (typeof opened === 'string') this.#unusable = opened;
  }

  /** The window, brought back from the tray or from behind. */
  show(): void {
    if (!this.#window) return this.#showWindow();
    if (this.#window.isMinimized()) this.#window.restore();
    this.#window.show();
    this.#window.focus();
  }

  /** From now on a closed window closes. */
  quitting(): void {
    this.#quitting = true;
  }

  async #open(at: { readonly listen?: string, readonly port?: number } = {}): Promise<{ readonly host: Host, readonly dm: TableClient }> {
    const storage = this.#requireStorage();
    await backupBeforeUpdate(storage, this.#dir);
    const host = await Host.open({
      storage,
      clock: systemClock,
      random: systemRandom,
      packs: this.#packs,
      sealer: this.#sealer,
      code: app.getVersion(),
      appDir: existsSync(APP_INDEX) ? APP_DIR : null,
      listen: lanAddresses()[0] ?? LOOPBACK,
      ...portFromEnv(),
      ...at,
    });
    // Held from here, so that what fails next still stops it.
    this.#host = host;
    const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
    this.#dm = dm;
    dm.onChange(() => this.#push());
    host.gateway.onWaiting(() => this.#push());
    // The table must keep answering while the DM's PC sits idle through the session.
    this.#awake = powerSaveBlocker.start('prevent-app-suspension');
    this.#network = setInterval(() => void this.#followNetwork(), NETWORK_CHECK_MS);
    void this.#checkProfile(host);
    return { host, dm };
  }

  /** Opens the table, or keeps why it could not for the window: nothing on disk is taken away. */
  async #tryOpen(at: { readonly listen?: string, readonly port?: number } = {}): Promise<TableClient | null> {
    this.#failure = null;
    try {
      return (await this.#open(at)).dm;
    } catch (error) {
      console.error(error);
      await this.#closeTable();
      this.#failure = error instanceof Error ? error.message : String(error);
      return null;
    }
  }

  async #retry(): Promise<void> {
    if (this.#host || !this.#failure) throw new Error('there is nothing to try again');
    await this.#tryOpen();
    this.#push();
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
    if (this.#awake !== null) powerSaveBlocker.stop(this.#awake);
    if (this.#network !== null) clearInterval(this.#network);
    this.#awake = null;
    this.#network = null;
    const dm = this.#dm;
    const host = this.#host;
    this.#dm = null;
    this.#host = null;
    await dm?.close().catch(() => {});
    await host?.stop(reason).catch(() => {});
  }

  async #pickPack(): Promise<PickedPack | null> {
    this.#pickedPack = null;
    const picked = await dialog.showOpenDialog(this.#requireWindow(), {
      properties: ['openFile'],
      filters: [{ name: 'Twentide', extensions: ['json'] }],
    });
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return null;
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

  async #addPack(): Promise<void> {
    const checked = this.#pickedPack;
    const host = this.#host;
    const dm = this.#dm;
    if (!checked || !host || !dm) throw new Error('no pack was picked');
    this.#pickedPack = null;
    await this.#setPacks(dm, await host.keepPack(checked));
    await this.#reopen(host);
  }

  async #removePack(id: unknown): Promise<string | null> {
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
    await this.#reopen(host);
    return null;
  }

  async #setPacks(dm: TableClient, args: Readonly<Record<string, unknown>>): Promise<void> {
    const key = commandKey(await dm.submit('setPacks', { ...args }));
    if (!(await whenAnswered(dm, key))) throw new Error('the table refused the change of packs');
  }

  /** Reopens the table on the same address: the next epoch validates with the packs now recorded. */
  async #reopen(host: Host): Promise<void> {
    const at = { listen: host.address, port: host.port };
    this.#reopening = true;
    try {
      await this.#closeTable();
      const dm = await this.#tryOpen(lanAddresses().includes(at.listen) ? at : { port: at.port });
      if (dm) await whenView(dm);
    } finally {
      this.#reopening = false;
    }
    this.#push();
  }

  #loadedPacks(host: Host): LoadedPack[] {
    const builtIn = new Set(this.#packs.map((f) => f.id));
    return host.files.map((f) => {
      const { title, version } = f.json as AnyPack;
      return { id: f.id, hash: host.packs[f.id] ?? '', title, version, added: !builtIn.has(f.id) };
    });
  }

  async #create(input: unknown): Promise<void> {
    if (this.#host) throw new Error('a campaign is already open');
    const { name, dmName } = (input ?? {}) as { name?: unknown, dmName?: unknown };
    const campaignName = cleanName(name, 'the campaign name');
    const dm = cleanName(dmName, "the DM's name");
    await createCampaign(this.#requireStorage(), { name: campaignName, random: systemRandom, now: new Date(), sealer: this.#sealer });
    const opened = await this.#open();
    await whenView(opened.dm);
    await startCampaign(opened.dm, opened.host, dm);
  }

  /** A network gone or joined: the table moves to an address the PC still has, and the window shows the new QR. */
  async #followNetwork(): Promise<void> {
    const host = this.#host;
    if (!host) return;
    const found = lanAddresses();
    const seen = found.join(' ');
    if (!found.includes(host.address)) {
      const next = found[0] ?? LOOPBACK;
      try {
        await host.listenOn(next);
      } catch {
        return;
      }
    }
    this.#checks = (this.#checks + 1) % PROFILE_EVERY;
    const changed = seen !== this.#addresses;
    if (changed) {
      this.#addresses = seen;
      this.#push();
    }
    if (changed || this.#checks === 0) await this.#checkProfile(host);
  }

  async #checkProfile(host: Host): Promise<void> {
    if (await this.#watched.check(host.address)) this.#push();
  }

  async #chooseBackupFolder(): Promise<void> {
    const picked = await dialog.showOpenDialog(this.#requireWindow(), { properties: ['openDirectory', 'createDirectory'] });
    const folder = picked.filePaths[0];
    if (!picked.canceled && folder) await this.#backups.setFolder(folder);
  }

  async #backupNow(): Promise<boolean> {
    const storage = this.#requireStorage();
    const record = await readCampaign(storage);
    if (!record) throw new Error('no campaign is open');
    const picked = await dialog.showSaveDialog(this.#requireWindow(), {
      defaultPath: backupName(record, new Date()),
      filters: [{ name: 'Twentide', extensions: [BACKUP_SUFFIX.slice(1)] }],
    });
    if (picked.canceled || !picked.filePath) return false;
    writeBackup(storage, picked.filePath);
    return true;
  }

  async #pickBackup(): Promise<PickedBackup | null> {
    this.#picked = null;
    const picked = await dialog.showOpenDialog(this.#requireWindow(), {
      properties: ['openFile'],
      filters: [{ name: 'Twentide', extensions: [BACKUP_SUFFIX.slice(1)] }],
    });
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return null;
    const { name, lastChange, keysOpen } = await inspectBackup(path, this.#sealer);
    this.#picked = { path, newKeys: !keysOpen };
    return { name, lastChange, newKeys: !keysOpen };
  }

  /** The database replaced is kept beside it, so a restore can itself be undone. */
  async #restore(): Promise<void> {
    if (!this.#storage && this.#unusable === 'newer') throw new Error('the campaign was saved by a newer program');
    const picked = this.#picked;
    if (!picked) throw new Error('no backup was picked');
    const { path, newKeys } = picked;
    // What the DM confirmed is what is done: new keys send every phone back to the QR.
    if ((await inspectBackup(path, this.#sealer)).keysOpen === newKeys) throw new Error('the keys of this backup have changed since it was picked: pick it again');
    this.#picked = null;
    const putInPlace = await prepareRestore(path, this.#dbPath, newKeys ? { random: systemRandom, now: new Date(), sealer: this.#sealer } : null);
    const storage = this.#storage;
    const damaged = !storage;
    if (storage && (await readCampaign(storage))) writeBackup(storage, join(this.#dir, `before-restore_${fileStamp()}${BACKUP_SUFFIX}`));
    // With new keys the phones do not find this table again by themselves.
    await this.#close(newKeys ? 'closed' : undefined);
    if (damaged && existsSync(this.#dbPath)) renameSync(this.#dbPath, join(this.#dir, `damaged_${fileStamp()}.db`));
    putInPlace();
    await this.#openDatabase();
    await this.#tryOpen();
    this.#push();
  }

  #requireWindow(): BrowserWindow {
    if (!this.#window) throw new Error('the window is closed');
    return this.#window;
  }

  snapshot(): DeskSnapshot {
    const host = this.#host;
    const dm = this.#dm;
    const backup = this.#backups.status;
    if (!host || !dm) {
      const phase = this.#failure ? 'failed' : this.#storage ? 'new' : this.#unusable;
      const failure = this.#failure ? { detail: this.#failure, folder: this.#dir } : null;
      return { phase, failure, campaign: null, joinUrls: [], view: null, outbox: [], waiting: [], alerts: { attempts: 0, collisions: 0, suspicious: false }, publicNetwork: false, backup, packs: [], unreadablePacks: [], skippedContent: [] };
    }
    return {
      phase: 'open',
      failure: null,
      campaign: { id: host.record.id, name: host.record.name },
      // On the loopback address no phone can reach the table: no QR.
      joinUrls: host.address === LOOPBACK ? [] : host.joinUrls(),
      view: dm.view,
      outbox: outboxOf(dm),
      waiting: host.gateway.waiting,
      alerts: host.gateway.alerts,
      publicNetwork: this.#watched.warns,
      backup,
      packs: this.#loadedPacks(host),
      unreadablePacks: host.unreadable,
      skippedContent: host.skipped,
    };
  }

  #push(): void {
    const window = this.#window;
    if (!window || window.isDestroyed() || this.#reopening) return;
    const snapshot = this.snapshot();
    window.webContents.send(CHANNELS.update, snapshot);
    this.#shell.watch({
      requests: snapshot.view?.kind === 'dm' ? Object.keys(snapshot.view.state.pending) : [],
      waiting: snapshot.waiting.map((w) => w.key),
    });
  }

  /** Only the program's own page may call: a frame from anywhere else gets nothing. */
  #fromApp(event: IpcMainInvokeEvent): void {
    const url = event.senderFrame?.url ?? '';
    if (!isProgramUrl(url, pathToFileURL(APP_DIR).href) && !isDevUrl(url, DEV_ORIGIN)) throw new Error('not the program window');
  }

  #serveBridge(): void {
    ipcMain.handle(CHANNELS.snapshot, (event) => {
      this.#fromApp(event);
      return this.snapshot();
    });
    ipcMain.handle(CHANNELS.create, (event, input: unknown) => {
      this.#fromApp(event);
      return this.#create(input);
    });
    ipcMain.handle(CHANNELS.submit, async (event, type: unknown, args: unknown) => {
      this.#fromApp(event);
      if (!this.#dm) throw new Error('no campaign is open');
      if (typeof type !== 'string' || typeof args !== 'object' || args === null || Array.isArray(args)) throw new Error('a command is a type and its arguments');
      // Only adding a pack sets the packs: the table must hold the bytes it pins.
      if (type === 'setPacks') throw new Error('packs are changed in the campaign settings');
      return commandKey(await this.#dm.submit(type, args as Record<string, unknown>));
    });
    ipcMain.handle(CHANNELS.retry, (event) => {
      this.#fromApp(event);
      return this.#retry();
    });
    ipcMain.handle(CHANNELS.history, (event) => {
      this.#fromApp(event);
      return this.#host?.history() ?? [];
    });
    ipcMain.handle(CHANNELS.removedMonsters, (event) => {
      this.#fromApp(event);
      return this.#host?.removedMonsters() ?? [];
    });
    ipcMain.handle(CHANNELS.chooseBackupFolder, (event) => {
      this.#fromApp(event);
      return this.#chooseBackupFolder();
    });
    ipcMain.handle(CHANNELS.backupNow, (event) => {
      this.#fromApp(event);
      return this.#backupNow();
    });
    ipcMain.handle(CHANNELS.pickBackup, (event) => {
      this.#fromApp(event);
      return this.#pickBackup();
    });
    ipcMain.handle(CHANNELS.restoreBackup, (event) => {
      this.#fromApp(event);
      return this.#restore();
    });
    ipcMain.handle(CHANNELS.trustNetwork, (event) => {
      this.#fromApp(event);
      this.#watched.trust();
      this.#push();
    });
    ipcMain.handle(CHANNELS.setLocale, (event, locale: unknown) => {
      this.#fromApp(event);
      if (locale === 'en' || locale === 'it') this.#shell.setLocale(locale);
    });
    ipcMain.handle(CHANNELS.packs, (event) => {
      this.#fromApp(event);
      return (this.#host?.files ?? this.#packs).map((f) => f.json);
    });
    ipcMain.handle(CHANNELS.pickPack, (event) => {
      this.#fromApp(event);
      return this.#pickPack();
    });
    ipcMain.handle(CHANNELS.addPack, (event) => {
      this.#fromApp(event);
      return this.#addPack();
    });
    ipcMain.handle(CHANNELS.removePack, (event, id: unknown) => {
      this.#fromApp(event);
      return this.#removePack(id);
    });
    ipcMain.handle(CHANNELS.listenOn, async (event, address: unknown) => {
      this.#fromApp(event);
      if (typeof address !== 'string' || !lanAddresses().includes(address)) throw new Error('not an address of this PC');
      await this.#host?.listenOn(address);
      this.#push();
      if (this.#host) await this.#checkProfile(this.#host);
    });
    ipcMain.handle(CHANNELS.refuse, (event, key: unknown) => {
      this.#fromApp(event);
      if (typeof key !== 'string') throw new Error('a device key is a string');
      this.#host?.gateway.refuse(key);
    });
  }

  #showWindow(): void {
    const window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 360,
      minHeight: 480,
      title: 'Twentide',
      webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (DEV_ORIGIN) void window.loadURL(DEV_ORIGIN);
    else if (existsSync(APP_INDEX)) void window.loadFile(APP_INDEX);
    else void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent('<!doctype html><meta charset="utf-8"><title>Twentide</title><p>The app is not built: run <code>npm run build -w @twentide/app</code>.</p>')}`);
    // An open table goes on behind the closed window, reachable from the tray.
    window.on('close', (event) => {
      if (this.#quitting || !this.#host) return;
      event.preventDefault();
      window.hide();
      this.#shell.hidden();
    });
    window.on('closed', () => {
      this.#window = null;
    });
    this.#window = window;
  }

  async stop(): Promise<void> {
    this.#backups.stop();
    await this.#backups.run();
    await this.#close();
  }
}

// Run from the repository, the program keeps its data apart from the installed one, whose campaigns it could convert to
// a format the installed one does not read yet.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'Twentide-dev'));

// One program per campaign file: a second start only brings the first window forward, or closes it. It exits without
// saving anything: on a first run it would write its own encryption key over the one the campaign's keys are sealed with.
if (!app.requestSingleInstanceLock() || process.argv.includes(QUIT_SWITCH)) app.exit(0);
else {
  let program: Program | null = null;
  app.on('second-instance', (_event, argv) => (argv.includes(QUIT_SWITCH) ? app.quit() : program?.show()));
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => program?.quitting());
  app.on('will-quit', (event) => {
    if (!program) return;
    event.preventDefault();
    const stopping = program;
    program = null;
    // Everything is closed by then; a second `quit` after a prevented `will-quit` can be ignored.
    void stopping.stop().finally(() => app.exit(0));
  });
  app.setAppUserModelId(APP_ID);
  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    const dir = join(app.getPath('userData'), 'campaigns');
    mkdirSync(dir, { recursive: true });
    try {
      const sealer = await systemSealer();
      program = new Program(dir, sealer);
      await program.start();
    } catch (error) {
      // For example the port is taken by another program.
      dialog.showErrorBox('Twentide', error instanceof Error ? error.message : String(error));
      app.quit();
    }
  });
}

/** The size of a file the DM picked, for the message about it; 0 when it cannot be read. */
function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
