// What only a server has: "Your campaigns", the account and its sessions, the link that invites, signing out.
import { either, expect, openPlayer, openSection, test } from './app.ts';

test('web: a DM makes a campaign, admits a player by its link, and signs out', async ({ program }) => {
  const { page, shot } = program;
  await expect(page.getByText(either('You have no campaign yet.', 'Non hai ancora nessuna campagna.'))).toBeVisible();
  await expect(page.getByText(either('This device', 'Questo dispositivo'))).toBeVisible();
  await page.locator('form input').nth(0).fill('La Rocca');
  await page.locator('form input').nth(1).fill('Sam');
  await expect(page).toHaveTitle(/^(Your campaigns|Le tue campagne) · Twentide$/);
  await shot('web-campaigns');
  await page.locator('button[type=submit]').click();

  const link = page.getByLabel(either('Invitation link', 'Link di invito'));
  await expect(link).toHaveValue(/\/c\/[0-9a-f]{32}\/#/);
  await shot('web-invite');
  const phone = await openPlayer(program, await link.inputValue());
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: either('Admit', 'Ammetti') }).click();
  await expect(phone.locator('.shell')).toBeVisible();
  await expect(phone).toHaveTitle('La Rocca · Twentide');
  await expect(page).toHaveTitle('La Rocca · Twentide');

  // A new link replaces the one sent; who joined stays.
  const before = await link.inputValue();
  await page.getByRole('button', { name: either('New link', 'Nuovo link') }).click();
  await page.getByRole('dialog').getByRole('button', { name: either('New link', 'Nuovo link') }).click();
  await expect(link).not.toHaveValue(before);
  await expect(phone.locator('.shell')).toBeVisible();

  await openSection(page, /^(App settings|Impostazioni app|App)$/);
  await page.getByRole('link', { name: either('Your campaigns', 'Le tue campagne') }).click();
  await expect(page.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') })).toBeVisible();
  await page.getByRole('button', { name: either('Sign out', 'Esci') }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page).toHaveTitle(/^(Sign in|Accedi) · Twentide$/);
  await shot('web-sign-in');

  await page.locator('input[type=email]').fill('sam@example.com');
  await page.locator('button[type=submit]').click();
  await expect(page.locator('input[autocomplete=one-time-code]')).toBeVisible();
});
