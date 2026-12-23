// A campaign goes from the PC to a server, and back: each side says where it is played.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { answerDialogs, campaignWithCharacter, chooseFile, either, expect, openBrowserDm, openSection, test } from './app.ts';

const RESTORE = either('Restore', 'Ripristina');
/** For what the server starts a process to do. */
const SERVER = { timeout: 25_000 };

async function openBackups(dm: Page): Promise<void> {
  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: 'Backup' }).click();
}

test('move: a campaign is taken from the PC to a server, and back', async ({ program }) => {
  test.setTimeout(120_000);
  const { app, page: pc, shot } = program;
  const folder = await mkdtemp(join(tmpdir(), 'twentide-e2e-move-'));
  const { page: web, stop } = await openBrowserDm(app);
  try {
    await campaignWithCharacter(program);
    await answerDialogs(app, join(folder, 'out.twentide-backup'));
    await openBackups(pc);
    await shot('move-pc');
    await pc.getByRole('button', { name: either('Save and close here…', 'Salva e chiudi qui…') }).click();
    await pc.getByRole('dialog').getByRole('button', { name: either('Save and close here…', 'Salva e chiudi qui…') }).click();
    await expect(pc.getByText(/La Rocca/)).toBeVisible();
    await expect(pc.locator('.shell')).toHaveCount(0);
    await shot('move-pc-moved');

    await shot('move-web', web);
    await chooseFile(web, join(folder, 'out.twentide-backup'), () => web.getByRole('button', { name: either('Import from a backup…', 'Importa da un backup…') }).click());
    await expect(web.getByRole('alertdialog')).toContainText('La Rocca', SERVER);
    await shot('move-web-confirm', web);
    await web.getByRole('alertdialog').getByRole('button', { name: either('Import', 'Importa') }).click();
    await expect(web).toHaveTitle('La Rocca · Twentide', SERVER);
    await openSection(web, either('Characters', 'Personaggi'));
    await expect(web.locator('button', { hasText: 'Vex' }).first()).toBeVisible();

    await openBackups(web);
    const back = join(folder, 'back.twentide-backup');
    const name = app.evaluate(({ session }, to) => new Promise<string>((done) => {
      session.fromPartition('persist:dm').once('will-download', (_event, item) => {
        item.setSavePath(to);
        item.once('done', (_done, state) => done(`${state} ${item.getFilename()}`));
      });
    }), back);
    await web.getByRole('button', { name: either('Save a backup…', 'Salva un backup…') }).click();
    expect(await name).toMatch(/^completed La-Rocca_.*\.twentide-backup$/);
    await chooseFile(web, back, () => web.getByRole('button', { name: either('Restore from a backup…', 'Ripristina da un backup…') }).click());
    await expect(web.getByRole('alertdialog')).toContainText('La Rocca', SERVER);
    await web.getByRole('alertdialog').getByRole('button', { name: RESTORE }).click();
    await expect(web.getByRole('alertdialog')).toHaveCount(0, SERVER);
    await openSection(web, /^(App settings|Impostazioni app|App)$/);
    await web.getByRole('link', { name: either('All campaigns', 'Tutte le campagne') }).click();
    await expect(web.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') })).toBeVisible();
    await shot('move-web-campaigns', web);
    await web.locator('header a[href="/account"]').click();
    await expect(web.getByText(/ (from|da) 127\.0\.0\.1/)).toBeVisible();
    await web.getByRole('link', { name: either('Your campaigns', 'Le tue campagne') }).last().click();

    await answerDialogs(app, back);
    await pc.getByRole('button', { name: either('Restore from a backup…', 'Ripristina da un backup…') }).click();
    await pc.getByRole('alertdialog').getByRole('button', { name: RESTORE }).click();
    await expect(pc.locator('.shell')).toBeVisible();
  } finally {
    await stop();
    await rm(folder, { recursive: true, force: true });
  }
});
