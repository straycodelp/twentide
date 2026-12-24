// The one search: a window over whatever is open, for the DM and for a player on a phone.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

const SEARCH = either('Search', 'Cerca');
const box = (page: Page) => page.getByRole('dialog').getByRole('searchbox');

test('search: opened over a section, it finds, reads in place, and comes back to what was looked for', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Diario|Journal/);
  await page.getByRole('button', { name: either('New entry', 'Nuova voce') }).click();
  await page.locator('form textarea').fill('The mill');
  await page.keyboard.press('Control+k');
  await expect(box(page)).toBeFocused();
  await program.shot('search-start');
  await box(page).fill('fireball');
  await page.getByRole('button', { name: /Fireball/ }).first().click();
  await expect(page.locator('dt', { hasText: either('School', 'Scuola') })).toBeVisible();
  await program.shot('search-spell');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('form textarea')).toHaveValue('The mill');

  // The button of the menu, or the lens of a narrow window; what was looked for is there, and gives way to what is typed.
  const lens = page.locator('.side-search');
  await ((await lens.isVisible()) ? lens : page.getByRole('button', { name: either('Search', 'Cerca') })).click();
  await expect(box(page)).toHaveValue('fireball');
  await page.keyboard.type('longsword');
  await expect(box(page)).toHaveValue('longsword');
  await page.getByRole('button', { name: /Longsword/ }).first().click();
  await program.shot('search-item');
  await box(page).fill('barbarian');
  await page.getByRole('button', { name: /^Barbarian/ }).first().click();
  await page.getByRole('button', { name: either('Rage', 'Ira'), exact: true }).click();
  await expect(box(page)).toHaveValue(/Rage|Ira/);
  await expect(page.getByRole('dialog').locator('button[aria-expanded=true]')).toBeInViewport();
  await program.shot('search-feature');
  await box(page).fill('fire');
  await program.shot('search-groups');
  await page.getByRole('button', { name: /^(Show all|Mostra tutti)/ }).first().click();
  await expect(page.locator('.search-group')).toHaveCount(0);
  await program.shot('search-one-group');

  // A click outside closes it even after typing.
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.getByRole('radio', { name: either('Everything', 'Tutto') }).click();
  await box(page).fill('vex');
  await program.shot('search-character');
  await page.getByRole('dialog').getByRole('button', { name: /^Vex Barb/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.sheet')).toBeVisible();
});

test('search: its window closes when no animation runs', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.evaluate(() => {
    const still = new CSSStyleSheet();
    still.replaceSync('dialog { animation: none !important; }');
    document.adoptedStyleSheets = [still];
  });
  await page.keyboard.press('Control+k');
  await expect(box(page)).toBeFocused();
  await page.getByRole('dialog').getByRole('button', { name: either('Close', 'Chiudi'), exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('search: a player searches from a phone, from wherever the page is, without sideways scroll', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Giocatori|Players/);
  const url = await page.locator('img.qr').getAttribute('data-url');
  const phone = await openPlayer(program, url ?? '');
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Ada');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(phone.locator('.shell')).toBeVisible();
  // A section an older build had kept leaves no empty page.
  await phone.evaluate(() => sessionStorage.setItem('twentide-section', 'search'));
  await phone.reload();
  await expect(phone.locator('.menu-item.active')).toHaveCount(1);
  await program.shot('search-phone-bar', phone);
  await phone.locator('.topbar').getByRole('button', { name: SEARCH }).click();
  await box(phone).fill('elf');
  await expect(phone.getByRole('dialog').locator('li button').first()).toContainText(/Species|Specie/);
  await phone.getByRole('dialog').locator('li button').first().click();
  await program.shot('search-phone', phone);
  expect(await phone.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await phone.getByRole('dialog').evaluate((d) => [...d.querySelectorAll('div')].filter((e) => getComputedStyle(e).overflowY === 'auto' && e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
});
