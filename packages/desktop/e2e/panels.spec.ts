// How the panel of a number opens: from the bottom of a phone, beside the number on a wide screen.
import { campaignWithCharacter, either, expect, openSection, test } from './app.ts';

const INITIATIVE = /Initiative|Iniziativa/;

test('panels: a dialog from the bottom of a phone', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.setViewportSize({ width: 390, height: 720 });
  await openSection(page, /Cronologia|History/);
  await openSection(page, /Personaggi|Characters/);
  await page.locator('button', { hasText: 'Vex' }).first().click();

  await page.locator('button.explain-button', { hasText: INITIATIVE }).click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => Math.round((await dialog.boundingBox())?.width ?? 0)).toBe(await page.evaluate(() => document.documentElement.clientWidth));
  await program.shot('panel-phone');
  await dialog.getByRole('button', { name: either('Close', 'Chiudi') }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A menu is not a form: it stays beside its button.
  await page.locator('.menu-more, .menu-item', { hasText: either('More', 'Altro') }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('panels: beside the number on a wide screen, closed by the X, keeping what was typed', async ({ program }) => {
  test.skip(test.info().project.name === 'phone', 'a phone opens these as dialogs');
  await campaignWithCharacter(program);
  const { page } = program;
  const tile = page.locator('button.explain-button', { hasText: INITIATIVE });
  const panel = page.getByRole('dialog');

  await tile.click();
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.mouse.click(5, 5);
  await expect(panel).toHaveCount(0);

  await tile.click();
  await panel.getByRole('spinbutton').fill('7');
  await page.mouse.click(5, 5);
  await expect(panel.getByRole('spinbutton')).toHaveValue('7');
  await program.shot('panel-desktop');
  await panel.getByRole('button', { name: either('Close', 'Chiudi') }).click();
  await expect(panel).toHaveCount(0);
});
