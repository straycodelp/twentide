// The program on the DM's PC: the campaign's desk in the main process, and the program's window, which reaches it
// only through bridge.ts.
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, session, shell, type IpcMainInvokeEvent } from 'electron';
import { BACKUP_SUFFIX, Desk, deskCalls, Lan, readPackFiles, type DeskCallName, type DeskFiles, type KeySealer } from '@twentide/server';
import { SOURCE_URL } from '@twentide/server/bridge';
import { NetworkWatch } from './network.ts';
import { devOrigin, isDevUrl, isProgramUrl } from './origin.ts';
import { ICON, Shell } from './shell.ts';
import { systemSealer } from './sealer.ts';
import { CHANNELS } from './bridge.ts';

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
/** The name Windows files the program under: the installer's `appId`, and another from the repository, so that they are not mixed up. */
const APP_ID = app.isPackaged ? 'app.twentide.desktop' : 'app.twentide.desktop.dev';
/** Closes the program already open, as its "Quit" does; for an installer that is about to replace it. */
const QUIT_SWITCH = '--quit';

class Program {
  readonly #desk: Desk;
  readonly #lan: Lan;
  #window: BrowserWindow | null = null;
  #quitting = false;
  readonly #shell = new Shell(
    () => this.#window,
    (tab) => {
      this.show();
      if (tab) this.#window?.webContents.send(CHANNELS.open, tab);
    },
    app.getLocale().startsWith('it') ? 'it' : 'en',
  );

  constructor(dir: string, sealer: KeySealer) {
    this.#lan = new Lan({ appDir: APP_DIR, ...portFromEnv(), network: new NetworkWatch(dir) });
    this.#desk = new Desk({
      dir,
      sealer,
      packs: readPackFiles(PACK_PATHS),
      code: app.getVersion(),
      files: this.#dialogs(),
      reach: this.#lan,
      keepAwake: () => {
        const id = powerSaveBlocker.start('prevent-app-suspension');
        return () => powerSaveBlocker.stop(id);
      },
      changed: () => this.#push(),
    });
  }

  async start(): Promise<void> {
    await this.#desk.start();
    this.#serveBridge();
    this.#shell.start();
    this.#showWindow();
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

  stop(): Promise<void> {
    return this.#desk.stop();
  }

  /** The files and folders the DM chooses, in the system's own dialogs. */
  #dialogs(): DeskFiles {
    const openOne = async (options: Electron.OpenDialogOptions): Promise<string | null> => {
      const picked = await dialog.showOpenDialog(this.#requireWindow(), options);
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    };
    const backups = [{ name: 'Twentide', extensions: [BACKUP_SUFFIX.slice(1)] }];
    return {
      pickPack: () => openOne({ properties: ['openFile'], filters: [{ name: 'Twentide', extensions: ['json'] }] }),
      pickBackup: () => openOne({ properties: ['openFile'], filters: backups }),
      saveBackup: async (defaultPath) => {
        const picked = await dialog.showSaveDialog(this.#requireWindow(), { defaultPath, filters: backups });
        return picked.canceled ? null : (picked.filePath || null);
      },
      pickBackupFolder: () => openOne({ properties: ['openDirectory', 'createDirectory'] }),
    };
  }

  #requireWindow(): BrowserWindow {
    if (!this.#window) throw new Error('the window is closed');
    return this.#window;
  }

  #push(): void {
    const window = this.#window;
    if (!window || window.isDestroyed()) return;
    const snapshot = this.#desk.snapshot();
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

  #handle(channel: string, answer: (...args: unknown[]) => unknown): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      this.#fromApp(event);
      return answer(...args);
    });
  }

  #serveBridge(): void {
    const desk = this.#desk;
    for (const [name, answer] of Object.entries(deskCalls(desk))) this.#handle(CHANNELS[name as DeskCallName], answer);
    this.#handle(CHANNELS.create, (input) => desk.create(input));
    this.#handle(CHANNELS.submit, (type, args) => desk.submit(type, args));
    this.#handle(CHANNELS.listenOn, (address) => this.#lan.listenOn(address));
    this.#handle(CHANNELS.trustNetwork, () => this.#lan.trustNetwork());
    this.#handle(CHANNELS.chooseBackupFolder, () => desk.chooseBackupFolder());
    this.#handle(CHANNELS.moveOut, () => desk.moveOut());
    this.#handle(CHANNELS.openHere, () => desk.openHere());
    this.#handle(CHANNELS.setLocale, (locale) => {
      if (locale === 'en' || locale === 'it') this.#shell.setLocale(locale);
    });
  }

  #showWindow(): void {
    const window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 360,
      minHeight: 480,
      title: 'Twentide',
      icon: ICON,
      webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    // The first notification makes a shortcut for APP_ID with Electron's icon, which the taskbar would take. Under a name
    // without one, it takes the window's.
    if (!app.isPackaged && process.platform === 'win32') window.setAppDetails({ appId: `${APP_ID}.window` });
    this.#shell.dress(window);
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    // No other window opens; the address of the source alone goes to the browser.
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url === SOURCE_URL) shell.openExternal(url).catch((error: unknown) => console.error('the browser did not open:', error));
      return { action: 'deny' };
    });
    if (DEV_ORIGIN) void window.loadURL(DEV_ORIGIN);
    else if (existsSync(APP_INDEX)) void window.loadFile(APP_INDEX);
    else void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent('<!doctype html><meta charset="utf-8"><title>Twentide</title><p>The app is not built: run <code>npm run build -w @twentide/app</code>.</p>')}`);
    // An open table goes on behind the closed window, reachable from the tray.
    window.on('close', (event) => {
      if (this.#quitting || !this.#desk.isOpen) return;
      event.preventDefault();
      window.hide();
      this.#shell.hidden();
    });
    window.on('closed', () => {
      this.#window = null;
    });
    this.#window = window;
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
