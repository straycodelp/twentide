// What only a server has: "Your campaigns", the account and its sessions, the link that invites, signing out.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

test('web: a DM makes a campaign, admits a player by its link, and signs out', async ({ program }) => {
  const { page, shot } = program;
  await expect(page.getByText(either('You have no campaign yet.', 'Non hai ancora nessuna campagna.'))).toBeVisible();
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
  await page.getByRole('link', { name: either('All campaigns', 'Tutte le campagne') }).click();
  await expect(page.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') })).toBeVisible();
  await shot('web-campaigns-grid');
  await page.getByRole('button', { name: either('New campaign', 'Nuova campagna') }).click();
  await expect(page.getByRole('dialog').locator('form input')).toHaveCount(2);
  await shot('web-campaigns-new');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: 'sam@example.com' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(either('This device', 'Questo dispositivo'))).toBeVisible();
  await shot('web-account');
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

test('web: the DM revokes one device, which may ask again, and a player unlinks their account and links it again', async ({ program }) => {
  const { page, shot, linkFor } = program;
  await campaignWithCharacter(program);
  await openSection(page, either('Players', 'Giocatori'));
  const link = await page.getByLabel(either('Invitation link', 'Link di invito')).inputValue();
  const admit = page.getByRole('button', { name: either('Admit', 'Ammetti') });

  const phone = await openPlayer(program, await linkFor('alice@example.com'), 'persist:alice-phone');
  await signIn(phone, 'alice@example.com');
  await phone.goto(link);
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await admit.click();
  await expect(phone.locator('.shell')).toBeVisible();

  await page.getByText(either('Devices: 1', 'Dispositivi: 1')).click();
  await expect(page.getByText(either('Connected', 'Connesso'))).toBeVisible();
  await shot('web-devices');
  await page.getByRole('button', { name: either('Revoke', 'Revoca') }).click();
  await shot('web-devices-revoke');
  await page.getByRole('dialog').getByRole('button', { name: either('Revoke', 'Revoca') }).click();
  await expect(page.getByText(either('Devices: 0', 'Dispositivi: 0'))).toBeVisible();

  const again = phone.getByRole('button', { name: either('Ask the DM to let me in again', 'Chiedi al DM di rientrare') });
  await expect(again).toBeVisible();
  await shot('web-refused', phone);
  await again.click();
  await admit.click();
  await expect(phone.locator('.shell')).toBeVisible();

  await openSection(page, either('History', 'Cronologia'));
  await expect(page.locator('li', { hasText: /(Device revoked|Dispositivo revocato) Alice/ })).toBeVisible();
  await shot('web-devices-history');

  await phone.goto(new URL('/campaigns', link).href);
  await phone.getByRole('button', { name: either('Unlink', 'Scollega') }).click();
  await shot('web-unlink', phone);
  await phone.getByRole('dialog').getByRole('button', { name: either('Unlink', 'Scollega') }).click();
  const open = phone.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') });
  await expect(open).toHaveCount(0);

  // The device is still in the campaign, and links the account from there.
  await phone.goto(new URL(link).origin + new URL(link).pathname);
  await expect(phone.locator('.shell')).toBeVisible();
  await openSection(phone, either('Settings', 'Impostazioni'));
  const relink = phone.getByRole('button', { name: either('Link my account', 'Collega il mio account') });
  await expect(relink).toBeVisible();
  await shot('web-relink', phone);
  await relink.click();
  // The page loads again, and its connection links the account.
  await expect(relink).toHaveCount(0);
  await expect(phone.locator('.shell')).toBeVisible();
  await expect(phone.locator('.connection')).toHaveCount(0);
  await phone.goto(new URL('/campaigns', link).href);
  await expect(open).toBeVisible();
});

test('web: an account asks to be deleted by typing its address, and is kept', async ({ program }) => {
  const { page, shot } = program;
  await campaignWithCharacter(program);
  await page.goto(new URL('/account', page.url()).href);
  const ask = page.getByRole('button', { name: either('Delete account', 'Elimina account') });
  await ask.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('La Rocca')).toBeVisible();
  await expect(dialog.locator('input')).toBeFocused();
  const confirm = dialog.getByRole('button', { name: either('Delete account', 'Elimina account') });
  await expect(confirm).toBeDisabled();
  await dialog.locator('input').fill('Sam@example.com');
  await shot('web-delete');
  await confirm.click();
  const keep = page.getByRole('button', { name: either('Keep the account', 'Tieni l’account') });
  await expect(keep).toBeVisible();
  await expect(ask).toHaveCount(0);
  await shot('web-delete-waiting');
  await page.goto(new URL('/campaigns', page.url()).href);
  await expect(page.getByRole('button', { name: either('Open La Rocca', 'Apri La Rocca') })).toBeVisible();
  await shot('web-delete-campaigns');
  await keep.click();
  await expect(keep).toHaveCount(0);
});

test('web: a DM has a campaign deleted, keeps it, then deletes it at once', async ({ program }) => {
  const { page, shot } = program;
  await campaignWithCharacter(program);
  await page.goto(new URL('/campaigns', page.url()).href);
  const button = (en: string, it: string) => page.getByRole('button', { name: either(en, it) });
  const confirm = async (en: string, it: string, picture: string): Promise<void> => {
    await button(en, it).click();
    await shot(picture);
    await page.getByRole('dialog').getByRole('button', { name: either(en, it) }).click();
  };
  await confirm('Delete La Rocca', 'Elimina La Rocca', 'web-campaign-delete');
  await expect(page.getByText(/^(Will be deleted on|Verrà eliminata il)/)).toBeVisible();
  await shot('web-campaign-waiting');
  await button('Keep La Rocca', 'Tieni La Rocca').click();
  await confirm('Delete La Rocca', 'Elimina La Rocca', 'web-campaign-delete');
  await confirm('Delete La Rocca now', 'Elimina ora La Rocca', 'web-campaign-delete-now');
  await expect(page.getByText(either('You have no campaign yet.', 'Non hai ancora nessuna campagna.'))).toBeVisible();
});

test('web: a plan says what it gives, stops at its limits, and once it has ended the campaign is only read', async ({ program }) => {
  const { page, shot, givePlan } = program;
  await givePlan('sam@example.com', 'campaigns=1 players=0 space=50MB until=2099-12-31');
  await campaignWithCharacter(program);
  const table = page.url();
  await openSection(page, either('Players', 'Giocatori'));
  const link = await page.getByLabel(either('Invitation link', 'Link di invito')).inputValue();
  const phone = await openPlayer(program, link);
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  const admit = page.getByRole('button', { name: either('Admit', 'Ammetti') });
  await admit.click();
  await expect(page.getByText(either('This campaign has as many players as it may.', 'Questa campagna ha già il numero massimo di giocatori.'))).toBeVisible();
  await shot('web-plan-players');
  await givePlan('sam@example.com', 'players=1');
  await expect(async () => {
    // Once it is in there is nothing to admit, however long the phone takes to show it.
    if (await admit.isVisible()) await admit.click({ timeout: 1000 });
    await expect(phone.locator('.shell')).toBeVisible({ timeout: 1000 });
  }).toPass();

  await page.goto(new URL('/campaigns', table).href);
  await expect(page.getByText(/^(This account has as many campaigns as it may|Questo account ha già il numero massimo di campagne)\. /)).toBeVisible();
  await expect(page.getByText(either('New campaign', 'Nuova campagna'))).toHaveCount(0);
  await shot('web-plan');
  await page.goto(new URL('/account', table).href);
  await expect(page.getByText(either('Campaigns: 1 of 1', 'Campagne: 1 su 1'))).toBeVisible();
  await shot('web-plan-account');

  await givePlan('sam@example.com', 'until=2026-01-31');
  await page.goto(new URL('/campaigns', table).href);
  await expect(page.getByText(/The plan ended on|Il piano è scaduto il/)).toBeVisible();
  await shot('web-plan-ended');
  await page.goto(table);
  await expect(page.getByText(/The plan of this campaign has ended|Il piano di questa campagna è scaduto/)).toBeVisible();
  await shot('web-plan-read-only');
  await openSection(page, either('Campaign settings', 'Impostazioni campagna'));
  await page.getByRole('tab', { name: either('Backups', 'Backup') }).click();
  await expect(page.getByRole('button', { name: either('Save a backup…', 'Salva un backup…') })).toBeVisible();
  await expect(page.getByText(either('Restore', 'Ripristino'))).toHaveCount(0);
});

test('web: a campaign that the others of the account leave no place for says so, and opens once one is closed', async ({ program }) => {
  const { page, shot } = program;
  const slugs = await page.evaluate(async () => {
    const made: string[] = [];
    for (const operation of ['A', 'B', 'C', 'D']) {
      const response = await fetch('/api/campaigns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operation: operation.repeat(22), name: operation, dmName: 'Sam' }) });
      made.push(((await response.json()) as { slug: string }).slug);
    }
    return made;
  });
  const at = (slug = ''): string => new URL(`/c/${slug}/?dm`, page.url()).href;
  const [last, first, ...others] = slugs;
  for (const slug of others) await expect((await openPlayer(program, at(slug), 'persist:dm')).locator('.shell')).toBeVisible();
  await page.goto(at(first));
  await expect(page.locator('.shell')).toBeVisible();
  // In a window of its own: a refused connection is an error in the console.
  const crowded = await openPlayer(program, at(last), 'persist:dm');
  await expect(crowded.getByRole('status').filter({ hasText: /^(As many campaigns of this account|Sono già in uso tutte le campagne)/ })).toBeVisible();
  await shot('web-crowded-out', crowded);
  await page.goto(new URL('/campaigns', page.url()).href);
  await expect(crowded.locator('.shell')).toBeVisible({ timeout: 20_000 });
  await expect(crowded.locator('.connection')).toHaveCount(0);
});
