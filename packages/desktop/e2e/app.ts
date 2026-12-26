// The built program, started on a data folder of its own so that no real campaign is touched.
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import electronPath from 'electron';
import { startService, WORKER } from './service/start.ts';

const DESKTOP = join(import.meta.dirname, '..');
const SHOTS = join(import.meta.dirname, 'shots');
const VIEWPORT = { width: 1280, height: 860 };
// A shot finishes every animation: a toast's countdown, ended, would close the toast.
const STILL_TOASTS = '.toast-countdown { animation: none !important }';

export interface Program {
  readonly app: ElectronApplication
  readonly page: Page
  /** Saves a window (the DM's by default) as `e2e/shots/<name>.png`, to be looked at. */
  readonly shot: (name: string, window?: Page) => Promise<void>
  /** A link that signs `email` in to the service of a browser's DM. */
  readonly linkFor: (email: string) => Promise<string>
  /** Changes the plan of an account of that service, as whoever runs it does. */
  readonly givePlan: (email: string, words: string) => Promise<void>
}

/** Starts the program on `data`: a data folder of its own is a PC of its own, since the keys at rest are sealed with it. */
export async function launch(data: string, port = '0', program = DESKTOP): Promise<ElectronApplication> {
  const env = { ...process.env, TWENTIDE_PORT: port } as Record<string, string>;
  const app = await electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${data}`, ...(BACKGROUND ? STILL_DRAWN : [])], cwd: program, env });
  await keepAside(app);
  return app;
}

/** `BACKGROUND=1`: windows are moved past the last screen as they open, out of sight. */
const BACKGROUND = Boolean(process.env['BACKGROUND']);
/** A window nobody sees is still drawn, so that it can be clicked and photographed. */
const STILL_DRAWN = ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'];

/**
 * Leaves the screen and the keyboard to whoever is working: windows never take the focus, and open on a second screen
 * where there is one. The specs type and click through the debugger, which needs neither.
 */
const keepAside = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ app: program, BrowserWindow, screen }, hidden) => {
    const aside = (window: Electron.BrowserWindow): void => {
      window.setFocusable(false);
      if (hidden) {
        window.setSkipTaskbar(true);
        window.setPosition(Math.max(...screen.getAllDisplays().map((display) => display.bounds.x + display.bounds.width)) + 100, 0);
        return;
      }
      const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id);
      if (other) window.setPosition(other.workArea.x, other.workArea.y);
    };
    for (const window of BrowserWindow.getAllWindows()) aside(window);
    program.on('browser-window-created', (_event, window) => aside(window));
  }, BACKGROUND);

/** Where the DM's screens are: the program's window, or a browser at a service, as wide as a desktop or a phone. */
export type DmScreens = 'program' | 'browser' | 'phone';

/**
 * A browser signed in to a service of its own, at "Your campaigns": a window with no bridge to the program, on a
 * partition of its own.
 */
export async function openBrowserDm(app: ElectronApplication): Promise<{ readonly page: Page, readonly stop: () => Promise<void>, readonly linkFor: (email: string) => Promise<string>, readonly givePlan: Program['givePlan'] }> {
  const { line, stop, ask } = await startService('dm-run.ts', WORKER);
  const page = await openPlayer({ app }, line, 'persist:dm');
  await page.getByRole('button', { name: either('Confirm sign-in', 'Conferma l’accesso') }).click();
  await page.waitForURL(/\/campaigns$/);
  return { page, stop, linkFor: ask, givePlan: async (email, words) => void (await ask(`plan ${email} ${words}`)) };
}

export const test = base.extend<{ program: Program, emulated: boolean, screens: DmScreens }>({
  screens: ['program', { option: true }],
  // An emulated viewport stays put when the window is resized: a spec about resizing turns it off.
  emulated: [true, { option: true }],
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a function needs from this parameter
  program: async ({ emulated, screens }, use) => {
    const data = await mkdtemp(join(tmpdir(), 'twentide-e2e-'));
    await mkdir(SHOTS, { recursive: true });
    // A free port, so that a program already open does not stop the run.
    const app = await launch(data);
    const first = await app.firstWindow();
    const remote = screens === 'program' ? null : await openBrowserDm(app);
    const page = remote?.page ?? first;
    if (emulated) await page.setViewportSize(screens === 'phone' ? PHONE : VIEWPORT);
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      const prefix = screens === 'program' ? '' : `${screens}-`;
      const noService = (): Promise<never> => Promise.reject(new Error('there is no service'));
      await use({ app, page, linkFor: remote?.linkFor ?? noService, givePlan: remote?.givePlan ?? noService, shot: async (name, window = page) => void (await window.screenshot({ path: join(SHOTS, `${prefix}${name}.png`), animations: 'disabled', style: STILL_TOASTS })) });
      // A screen that logs an error is broken even when it looks right. Closing the window logs some, so look first.
      expect(errors).toEqual([]);
    } finally {
      await app.close();
      await remote?.stop();
      await rm(data, { recursive: true, force: true });
    }
  },
});

export { expect };

const PHONE = { width: 420, height: 820 };

/**
 * A player's phone: a window with no bridge to the program, so it runs the player's app as a browser would, at the
 * address the DM's QR holds.
 */
export async function openPlayer({ app }: Pick<Program, 'app'>, url: string, device = ''): Promise<Page> {
  const [window] = await Promise.all([
    app.waitForEvent('window'),
    // Windows of one partition are one device: a second player needs a partition of their own.
    app.evaluate(({ BrowserWindow }, [address, partition]) => void new BrowserWindow({ width: 420, height: 820, webPreferences: partition ? { partition } : {} }).loadURL(address ?? ''), [url, device]),
  ]);
  await window.setViewportSize(PHONE);
  return window;
}

/** Resizes the program's real window, as a person does. */
export async function resizeWindow({ app }: Program, width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w ?? 0, h ?? 0), [width, height]);
}

/** Text in either locale: the program opens in the system's language. */
export const either = (en: string, it: string): RegExp => new RegExp(`^(${en}|${it})$`);

/** Opens the row of an item on its controls, where they do not all fit beside its name. */
export async function openItem(item: Locator): Promise<void> {
  // An item just added may not be in the list yet.
  await item.waitFor();
  const row = item.locator('button[aria-expanded="false"]');
  if ((await row.count()) > 0) await row.first().click();
}

/** A section by its name in the menu: on a narrow window some are behind "More". */
export async function openSection(window: Page, label: RegExp): Promise<void> {
  const item = window.locator('.menu-item', { hasText: label });
  // Tried again: right after a resize the menu may still be moving its entries behind "More".
  await expect(async () => {
    if ((await item.count()) === 0 && (await window.locator('.menu-more').count()) === 0) await window.locator('.menu-item', { has: window.locator('.menu-label', { hasText: either('More', 'Altro') }) }).click({ timeout: 1000 });
    await item.click({ timeout: 1000 });
  }).toPass();
}

/** A new campaign with one character, on the DM's screen. */
export async function campaignWithCharacter({ page }: Program, character = 'Vex', className?: RegExp): Promise<void> {
  await page.waitForSelector('form');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill('La Rocca');
  await inputs.nth(1).fill('Sam');
  await page.locator('button[type=submit]').click();
  await page.waitForSelector('.shell');
  await page.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await page.getByRole('button', { name: /Nuovo|New/ }).first().click();
  await page.getByRole('dialog').locator('input').first().fill(character);
  if (className) {
    // A class by its name in either language: the options carry the ids.
    const select = page.getByRole('dialog').locator('label', { hasText: /^(Classe|Class)/ }).locator('select');
    const value = await select.locator('option', { hasText: className }).getAttribute('value');
    await select.selectOption(value);
  }
  await page.getByRole('dialog').locator('button[type=submit]').click();
  await page.waitForSelector('.sheet');
}

/** The system's dialogs of the program cannot be driven: they answer with `path`. */
export const answerDialogs = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, path);

/** Gives `file` to the screens of a browser, which ask for one at `ask`. */
export async function chooseFile(page: Page, file: string, ask: () => Promise<void>): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ask()]);
  await chooser.setFiles(file);
}

/** Picks the pack at `file` in the campaign's contents, which are open. */
export async function pickPack({ app, page }: Pick<Program, 'app' | 'page'>, file: string): Promise<void> {
  const ask = (): Promise<void> => page.getByRole('button', { name: either('Add a pack…', 'Aggiungi un pacchetto…') }).click();
  if (test.info().project.name !== 'program') return chooseFile(page, file, ask);
  await answerDialogs(app, file);
  await ask();
}

interface Asked {
  readonly view: { readonly state: any, readonly at: unknown }
}

/**
 * Asks the campaign what a spec does not click through: of the program's bridge, or in a browser over a connection
 * of its own to the DM's channel.
 */
function askDesk(page: Page, call: 'snapshot' | 'submit', type = '', args: object = {}): Promise<any> {
  return page.evaluate(async ([what, command, input]) => {
    const { twentide } = window as unknown as { twentide?: Record<string, (...given: unknown[]) => Promise<unknown>> };
    if (twentide) return what === 'submit' ? twentide['submit']?.(command, input) : twentide['snapshot']?.();
    const socket = new WebSocket(new URL('dm', location.href.replace(/^http/, 'ws')));
    const id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    try {
      return await new Promise((done, fail) => {
        let asked = false;
        socket.addEventListener('error', () => fail(new Error('no connection to the DM\u2019s channel')));
        socket.addEventListener('message', ({ data }) => {
          const message = JSON.parse(String(data));
          if (message.t === 'failed') fail(new Error(message.error));
          else if (message.t === 'answer') done(message.value);
          else if (message.t === 'snapshot' && !asked) {
            asked = true;
            const { campaign, view, restored } = message.snapshot;
            if (what === 'snapshot') done(message.snapshot);
            else socket.send(JSON.stringify({ id, call: what, args: [command, input, campaign.id, view.at, restored] }));
          }
        });
      });
    } finally {
      socket.close();
    }
  }, [call, type, args] as const);
}

export const deskState = async (page: Page): Promise<any> => ((await askDesk(page, 'snapshot')) as Asked).view.state;
export const deskSubmit = async (page: Page, type: string, args: object): Promise<void> => void (await askDesk(page, 'submit', type, args));

const newId = (prefix: string): string => `${prefix}_${randomBytes(16).toString('base64url')}`;

/** A fight in its first round, of `count` goblins named in their order. */
export async function goblinFight(page: Page, count: number): Promise<void> {
  const combat = newId('cmb');
  const goblins = Array.from({ length: count }, (_, i) => ({ kind: 'monster', id: newId('cbt'), name: `Goblin ${i + 1}`, monster: null, reveal: 'name' }));
  await deskSubmit(page, 'startCombat', { combat, combatants: goblins });
  for (const [i, { id }] of goblins.entries()) await deskSubmit(page, 'setInitiative', { combat, combatant: id, value: 20 - i });
  await deskSubmit(page, 'nextTurn', { combat, from: null });
}

/** The amounts for the combatants ticked: beside the order, or behind a button where there is no room. */
export async function openTargets(page: Page): Promise<void> {
  const amount = page.getByLabel(either('The same for all', 'Uguale per tutti'));
  const button = page.locator('.fight-foot button');
  await expect(amount.or(button)).toBeVisible();
  if (await button.isVisible()) await button.click();
}

/** Opens the form that adds to the fight. It closes once something is added. */
export const openAdding = (page: Page): Promise<void> => page.getByRole('button', { name: either('Add to the fight', 'Aggiungi alla battaglia') }).click();

/** A narrow sheet keeps counters, slots and stored values in a tab of their own; a wide one has no such tab. */
export async function openOverview(window: Page): Promise<void> {
  const tab = window.getByRole('tab', { name: either('Overview', 'Panoramica') });
  if ((await tab.count()) > 0) await tab.click();
}

/** An action on all the characters: on a phone they are in a menu. */
export async function partyAction(page: Page, name: RegExp): Promise<void> {
  const more = page.getByRole('button', { name: either('More for the characters', 'Altro per i personaggi') });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name }).click();
}
