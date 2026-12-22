// The one search: found by name in either language, opened in place, for the DM and for a player on a phone.
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

test('search: the DM finds a spell, a condition and an item, and comes back to what was looked for', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, either('Search', 'Cerca'));
  await program.shot('search-start');
  const box = page.locator('input[type=search]');
  await box.fill('fireball');
  await page.getByRole('button', { name: /Fireball/ }).first().click();
  await expect(page.locator('dt', { hasText: either('School', 'Scuola') })).toBeVisible();
  await program.shot('search-spell');
  await openSection(page, /Cronologia|History/);
  await openSection(page, either('Search', 'Cerca'));
  await expect(box).toHaveValue('fireball');
  await box.fill('longsword');
  await page.getByRole('button', { name: /Longsword/ }).first().click();
  await program.shot('search-item');
  await box.fill('barbarian');
  await page.getByRole('button', { name: /^Barbarian/ }).first().click();
  await program.shot('search-class');
  await page.getByRole('button', { name: either('Rage', 'Ira'), exact: true }).click();
  await expect(box).toHaveValue(/Rage|Ira/);
  await program.shot('search-feature');
  await box.fill('');
  await page.getByRole('radio', { name: either('Features', 'Privilegi') }).click();
  await program.shot('search-features');
  await page.getByRole('radio', { name: either('Rules', 'Regole') }).click();
  await expect(page.locator('[role=status]')).toBeVisible();
  await program.shot('search-rules');
});

test('search: a player searches from a phone, without sideways scroll', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Giocatori|Players/);
  const url = await page.locator('img.qr').getAttribute('data-url');
  const phone = await openPlayer(program, url ?? '');
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Ada');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(phone.locator('.shell')).toBeVisible();
  await openSection(phone, either('Search', 'Cerca'));
  await phone.locator('input[type=search]').fill('elf');
  await phone.locator('li button').first().click();
  await program.shot('search-phone', phone);
  expect(await phone.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth)).toBeLessThanOrEqual(0);
});
