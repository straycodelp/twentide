// The PC is lost: its last backup is restored on another, and a phone joins again as the same player.
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { campaignWithCharacter, expect, launch, openPlayer, openSection, test } from './app.ts';

const PLAYERS = /Giocatori|Players/;

async function freePort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((done) => void server.listen(0, () => done()));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => void server.close(done));
  return String(port);
}

/** The system's file dialogs answer with `path`. */
const answerDialogs = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, path);

const qrOf = async (dm: Page): Promise<string> => (await dm.locator('img.qr').getAttribute('data-url')) ?? '';

async function restore(dm: Page): Promise<void> {
  await dm.getByRole('button', { name: /Ripristina da un backup|Restore from a backup/ }).click();
  await expect(dm.getByRole('alertdialog')).toContainText(/altro PC|another PC/);
}

const confirm = (dm: Page): Promise<void> => dm.getByRole('alertdialog').getByRole('button', { name: /^(Ripristina|Restore)$/ }).click();

test('restore: a backup of a lost PC brings the campaign back on another one', async ({ program }) => {
  test.setTimeout(120_000);
  const { page: old, shot } = program;
  const data = await mkdtemp(join(tmpdir(), 'twentide-e2e-other-'));
  const backup = join(data, 'last.twentide-backup');

  // The old PC: Alice is admitted, and Vex is hers.
  await campaignWithCharacter(program);
  await openSection(old, PLAYERS);
  const before = await openPlayer(program, await qrOf(old));
  await before.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await before.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await old.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(before.locator('.shell')).toBeVisible();
  await old.getByLabel(/Aggiungi un personaggio a Alice|Add a character to Alice/).selectOption({ label: 'Vex' });
  await expect(before.getByText('Vex').first()).toBeVisible();
  await answerDialogs(program.app, backup);
  await openSection(old, /Campagna|Campaign/);
  await old.getByRole('tab', { name: /Backup/ }).click();
  await old.getByRole('button', { name: /Salva un backup|Save a backup/ }).click();
  await expect(old.getByRole('status').filter({ hasText: /Backup salvato|Backup saved/ })).toBeVisible();

  const other = await launch(join(data, 'program'), await freePort());
  try {
    const dm = await other.firstWindow();
    await dm.setViewportSize({ width: 1280, height: 860 });
    await answerDialogs(other, backup);
    await restore(dm);
    await shot('restore-other-pc', dm);
    await confirm(dm);

    const admit = async (phone: Page): Promise<void> => {
      await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
      // The DM is offered the player who is already there, not a new one.
      const person = dm.getByLabel(/^(Giocatore|Player)/).first();
      await expect(person.locator('option:checked')).toHaveText('Alice');
      await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
      await expect(phone.getByText('Vex').first()).toBeVisible();
    };
    await expect(dm.locator('img.qr')).toBeVisible();
    const phone = await openPlayer({ app: other }, await qrOf(dm));
    await phone.getByLabel(/Il tuo nome|Your name/).fill('alice');
    await admit(phone);

    // Restored again at the same address: the phone that knew the table scans, and is not taken for a revoked one.
    await openSection(dm, /Campagna|Campaign/);
    await dm.getByRole('tab', { name: /Backup/ }).click();
    const first = await phone.url();
    await restore(dm);
    await confirm(dm);
    await expect(dm.locator('img.qr')).toBeVisible();
    await expect(phone.getByText(/Connessione persa|Connection lost|Connessione al tavolo|Connecting to the table/)).toBeVisible();
    await shot('restore-phone-old-table', phone);
    // The search is still in reach, under the line, however far the page is scrolled.
    const bottomOf = async (selector: string): Promise<number> => phone.locator(selector).evaluate((e) => e.getBoundingClientRect().bottom);
    const topOf = async (selector: string): Promise<number> => phone.locator(selector).evaluate((e) => e.getBoundingClientRect().top);
    await phone.evaluate(() => window.scrollTo(0, 400));
    expect(await topOf('.topbar button')).toBeGreaterThanOrEqual((await bottomOf('.connection')) - 1);
    await shot('restore-phone-scrolled', phone);
    const again = await qrOf(dm);
    expect(new URL(again).origin).toBe(new URL(first).origin);
    await phone.goto(again);
    await phone.reload();
    await expect(phone.getByLabel(/Il tuo nome|Your name/)).toHaveValue('alice');
    await admit(phone);
    await shot('restore-players', dm);
  } finally {
    await other.close();
    await rm(data, { recursive: true, force: true });
  }
});
