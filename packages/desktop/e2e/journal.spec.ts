// The DM's journal: written, kept while another section is open, revealed to a phone and hidden again.
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

const JOURNAL = either('Journal', 'Diario');

test('journal: an entry is private until it is revealed, and a phone reads it as it is now', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Giocatori|Players/);
  const url = await page.locator('img.qr').getAttribute('data-url');
  const phone = await openPlayer(program, url ?? '');
  await phone.getByLabel(/Il tuo nome|Your name/).fill('Ada');
  await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(phone.locator('.shell')).toBeVisible();

  await openSection(page, JOURNAL);
  await program.shot('journal-empty');
  await page.getByRole('button', { name: either('New entry', 'Nuova voce') }).click();
  await page.getByLabel(either('Title', 'Titolo')).fill('The mill');
  const text = page.locator('form textarea');
  await text.fill('The miller knows.\nthe cellar is locked');
  await program.shot('journal-form');

  // Another section, and back: what was being written is still there.
  await openSection(page, /Battaglia|Combat/);
  await openSection(page, JOURNAL);
  await expect(text).toHaveValue('The miller knows.\nthe cellar is locked');
  await page.getByRole('button', { name: either('Save', 'Salva') }).click();
  const entry = page.locator('.note', { hasText: 'The mill' });
  const reveal = entry.getByRole('switch');
  await expect(reveal).not.toBeChecked();
  await expect(phone.locator('.menu-item', { hasText: JOURNAL })).toHaveCount(0);
  await program.shot('journal-card');

  // Revealing asks first: closing the question reveals nothing.
  await reveal.click();
  await program.shot('journal-reveal');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(reveal).not.toBeChecked();
  await reveal.click();
  await page.getByRole('dialog').getByRole('button', { name: either('Reveal', 'Rivela') }).click();
  await expect(reveal).toBeChecked();
  // On the menu, with the number of what has not been read.
  await openSection(phone, /^(Journal|Diario)/);
  await expect(phone.locator('.note')).toContainText('the cellar is locked');

  await entry.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await text.fill('The mill burnt down.\n\n' + 'Nobody knows who lit the fire, and the miller is gone. '.repeat(20));
  await program.shot('journal-edit-revealed');
  await page.getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(phone.locator('.note')).toContainText('The mill burnt down.');
  await program.shot('journal-phone', phone);
  expect(await phone.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth)).toBeLessThanOrEqual(0);
  const height = async (): Promise<number> => (await entry.boundingBox())?.height ?? 0;
  const cut = await height();
  await program.shot('journal-cards');
  await entry.getByRole('button', { name: either('Read it all', 'Leggi tutto') }).click();
  expect(await height()).toBeGreaterThan(cut);

  await reveal.click();
  await expect(phone.locator('.note')).toHaveCount(0);

  await entry.getByRole('button', { name: either('Remove', 'Togli') }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.note')).toHaveCount(0);
  await page.locator('.toast', { hasText: /Journal entry removed|Voce del diario tolta/ }).getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(page.locator('.note')).toHaveCount(1);
  await openSection(page, /Cronologia|History/);
  await program.shot('journal-history');
});
