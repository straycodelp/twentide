// Monsters in a fight: numbered copies with their armor class and hit points, damage to several at once, the band.
import { campaignWithCharacter, either, expect, test } from './app.ts';

test('monsters: copies, damage to two at once, and the band', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');

  await page.getByLabel(/Nome del mostro|Monster’s name/).fill('Goblin');
  await page.getByLabel(/^(Armor class|Classe armatura)$/).fill('15');
  await page.getByLabel(/^(Hit points|Punti ferita)$/).fill('10');
  await page.getByRole('button', { name: /^(Increase|Aumenta)/ }).first().click();
  await page.getByRole('button', { name: /^(Increase|Aumenta)/ }).first().click();
  await page.getByLabel(/Players see|I giocatori vedono/).selectOption('band');
  await page.getByRole('button', { name: either('Add the monster', 'Aggiungi il mostro') }).click();
  await expect(page.locator('.fighter', { hasText: /Goblin [123]/ })).toHaveCount(3);
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/AC 15|CA 15/);
  await program.shot('monsters-added');

  await page.getByRole('checkbox', { name: /Goblin 1/ }).check();
  await page.getByRole('checkbox', { name: /Goblin 2/ }).check();
  await page.getByLabel(/^(The same for all|Uguale per tutti)$/).fill('6');
  await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/4\/10/);
  await expect(page.locator('.fighter', { hasText: 'Goblin 3' })).toContainText(/10\/10/);
  await program.shot('monsters-hurt');

  await page.getByRole('checkbox', { name: /Goblin 1/ }).check();
  await page.getByLabel(/^(The same for all|Uguale per tutti)$/).fill('4');
  await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/0\/10/);
});
