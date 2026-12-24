// Starts the built program on a throwaway data folder holding a made-up campaign, so every screen has something to
// show. It is made again at every run, and no real campaign is touched. `npm run demo -- <file>` adds packs and the
// characters that use them: `{ "packs": ["<pack file>", ...], "heroes": [Hero, ...] }`, each pack after the ones it
// requires, its path relative to that file.
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import electronPath from 'electron';
import type { DeskBridge } from '../packages/desktop/src/bridge.ts';
import { makeCampaign, sender, type Extras } from './demo-campaign.ts';

declare const window: { readonly twentide: DeskBridge };

const DESKTOP = join(import.meta.dirname, '..', 'packages', 'desktop');
const EXTRAS_FILE = process.argv[2];

/** Adds one pack file as the DM does, answering the file dialog with it. */
async function addPack(app: ElectronApplication, page: Page, file: string): Promise<void> {
  // Once: the dialog is the DM's own afterwards.
  await app.evaluate(({ dialog }, path) => {
    const real = dialog.showOpenDialog;
    dialog.showOpenDialog = (async () => {
      dialog.showOpenDialog = real;
      return { canceled: false, filePaths: [path] };
    }) as typeof real;
  }, file);
  const picked = await page.evaluate(() => window.twentide.pickPack());
  if (picked === null || picked.problem !== null) throw new Error(`${file} cannot be added: ${picked?.problem} ${picked?.detail}`);
  await page.evaluate((pack) => window.twentide.addPack(pack), picked.id);
}

/** Adds the packs of the file given on the command line. Returns the characters that use them. */
async function addExtras(app: ElectronApplication, page: Page): Promise<Extras> {
  if (EXTRAS_FILE === undefined) return { packs: [], heroes: [] };
  const list = resolve(EXTRAS_FILE);
  const extras = JSON.parse(await readFile(list, 'utf8')) as Extras;
  for (const file of extras.packs) await addPack(app, page, join(dirname(list), file));
  return extras;
}

// A folder of its own, so several demos can be open together.
const data = await mkdtemp(join(tmpdir(), 'twentide-demo-'));
// A free port, so a program already open does not stop the demo.
const env = { ...process.env, TWENTIDE_PORT: '0' } as Record<string, string>;
const app = await electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${data}`], cwd: DESKTOP, env,
  // Playwright would otherwise show the light theme whatever the system says.
  colorScheme: null,
});
try {
  const closed = app.waitForEvent('close', { timeout: 0 });
  const page = await app.firstWindow();
  // The same for motion.
  await page.emulateMedia({ reducedMotion: null });
  await page.waitForSelector('form');
  await page.evaluate(() => window.twentide.create({ name: 'Demo: La Rocca', dmName: 'Sam' }));
  const send = sender(page);
  await makeCampaign(page, send, await addExtras(app, page));
  console.log('The demo is ready. Quit from the tray icon (closing the window only hides it), or press Ctrl+C here.');
  await closed;
  await rm(data, { recursive: true, force: true, maxRetries: 5 });
} catch (error) {
  await app.close();
  throw error;
}
