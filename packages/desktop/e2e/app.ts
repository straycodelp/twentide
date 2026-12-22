// The built program, started on a data folder of its own so that no real campaign is touched.
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import electronPath from 'electron';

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
}

/** Starts the program on `data`: a data folder of its own is a PC of its own, since the keys at rest are sealed with it. */
export async function launch(data: string, port = '0', program = DESKTOP): Promise<ElectronApplication> {
  const env = { ...process.env, TWENTIDE_PORT: port } as Record<string, string>;
  return electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${data}`], cwd: program, env });
}

export const test = base.extend<{ program: Program, emulated: boolean }>({
  // An emulated viewport stays put when the window is resized: a spec about resizing turns it off.
  emulated: [true, { option: true }],
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a function needs from this parameter
  program: async ({ emulated }, use) => {
    const data = await mkdtemp(join(tmpdir(), 'twentide-e2e-'));
    await mkdir(SHOTS, { recursive: true });
    // A free port, so that a program already open does not stop the run.
    const app = await launch(data);
    const page = await app.firstWindow();
    if (emulated) await page.setViewportSize(VIEWPORT);
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await use({ app, page, shot: async (name, window = page) => void (await window.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled', style: STILL_TOASTS })) });
      // A screen that logs an error is broken even when it looks right. Closing the window logs some, so look first.
      expect(errors).toEqual([]);
    } finally {
      await app.close();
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

/** A section by its name in the menu: on a narrow window some are behind "More". */
export async function openSection(window: Page, label: RegExp): Promise<void> {
  const item = window.locator('.menu-item', { hasText: label });
  // Tried again: right after a resize the menu may still be moving its entries behind "More".
  await expect(async () => {
    if ((await item.count()) === 0 && (await window.locator('.menu-more').count()) === 0) await window.locator('.menu-item', { hasText: either('More', 'Altro') }).click({ timeout: 1000 });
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
