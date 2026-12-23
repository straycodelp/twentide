// What only a server has: "Your campaigns", the account and its sessions, the link that invites, signing out.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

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

/** Signs a window in with a link of `email`'s. */
async function signIn(window: Page, email: string): Promise<void> {
  // The page says whose account it is before it is confirmed.
  await expect(window.getByText(email)).toBeVisible();
  await window.getByRole('button', { name: either('Confirm sign-in', 'Conferma l’accesso') }).click();
  await window.waitForURL(/\/campaigns$/);
}

test('web: a player with an account finds their sheet on a second device, without being admitted again', async ({ program }) => {
  const { page, shot, linkFor } = program;
  await campaignWithCharacter(program);
  await openSection(page, either('Players', 'Giocatori'));
  const link = await page.getByLabel(either('Invitation link', 'Link di invito')).inputValue();

  const phone = await openPlayer(program, await linkFor('alice@example.com'), 'persist:alice-phone');
  await signIn(phone, 'alice@example.com');
  await expect(phone.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') })).toHaveCount(0);
  await phone.goto(link);
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: either('Admit', 'Ammetti') }).click();
  await expect(phone.locator('.shell')).toBeVisible();
  await page.getByLabel(either('Add a character to Alice', 'Aggiungi un personaggio a Alice')).selectOption({ label: 'Vex' });
  await expect(phone.locator('.sheet-head')).toContainText('Vex');

  const tablet = await openPlayer(program, await linkFor('alice@example.com'), 'persist:alice-tablet');
  await expect(tablet.getByText('alice@example.com')).toBeVisible();
  await shot('web-link-whose', tablet);
  await signIn(tablet, 'alice@example.com');
  await shot('web-playing', tablet);
  await tablet.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') }).click();
  await expect(tablet.locator('.sheet-head')).toContainText('Vex');
  await expect(phone.locator('.sheet-head')).toContainText('Vex');
  await expect(page.getByText(either('Devices: 2', 'Dispositivi: 2'))).toBeVisible();

  const known = page.getByRole('switch', { name: /Players’ new devices|I nuovi dispositivi dei giocatori/ });
  await expect(known).toBeChecked();
  await known.click();
  await expect(known).not.toBeChecked();
  await shot('web-known');
});
