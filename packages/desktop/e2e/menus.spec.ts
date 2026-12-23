// The program's window: no menu bar, its keys still working, and the menu of a right click.
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './app.ts';

/** Keeps the labels of the next menu that opens instead of showing it: a real one waits for a person. */
const catchMenus = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function popup(this: Electron.Menu) {
      (globalThis as { caught?: string[] }).caught = this.items.filter((item) => item.type !== 'separator').map((item) => item.label);
    };
  });

const caught = (app: ElectronApplication): Promise<string[] | undefined> => app.evaluate(() => (globalThis as { caught?: string[] }).caught);

/** Presses Ctrl and a key as the window receives it from the keyboard. */
const press = (app: ElectronApplication, keyCode: string): Promise<void> =>
  app.evaluate(({ BrowserWindow }, key) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    for (const type of ['keyDown', 'keyUp'] as const) contents?.sendInputEvent({ type, keyCode: key, modifiers: ['control'] });
  }, keyCode);

const zoom = (app: ElectronApplication): Promise<number | undefined> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomLevel());

test('menus: no menu bar, zoom from the keyboard, and a right click on text', async ({ program: { app, page } }) => {
  await page.waitForSelector('form');
  expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull();

  await press(app, '=');
  await expect.poll(() => zoom(app)).toBeGreaterThan(0);
  await press(app, '0');
  await expect.poll(() => zoom(app)).toBe(0);
  await press(app, '-');
  await expect.poll(() => zoom(app)).toBeLessThan(0);
  await press(app, '0');
  await expect.poll(() => zoom(app)).toBe(0);

  // The editing keys do not come from a menu.
  const field = page.locator('form input').first();
  await field.fill('Rocca');
  await field.press('Control+a');
  await field.press('X');
  await expect(field).toHaveValue('X');
  await field.press('Control+z');
  await expect(field).toHaveValue('Rocca');

  await catchMenus(app);
  await field.click({ button: 'right' });
  await expect.poll(async () => (await caught(app))?.join()).toMatch(/^(Cut,Copy,Paste,Select all|Taglia,Copia,Incolla,Seleziona tutto)$/);
});
