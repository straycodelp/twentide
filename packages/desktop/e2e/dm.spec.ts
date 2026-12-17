// The DM's screens, walked on the built program.
import { campaignWithCharacter, either, expect, test } from './app.ts';

test('sheet: a new character opens on its overview', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await expect(page.locator('.sheet-head')).toContainText('Vex');
  await expect(page.getByRole('tab')).not.toHaveCount(0);
  await program.shot('sheet');
});

test('fight: roll initiative, then pass the turn', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.locator('.menu-item', { hasText: /Combattimento|Combat/ }).click();
  await program.shot('fight-start');
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');

  await page.getByRole('button', { name: either('Tira', 'Roll') }).first().click();
  await page.getByLabel(/Nome del mostro|Monster’s name/).fill('Goblin');
  await page.getByRole('button', { name: /Aggiungi il mostro|Add the monster/ }).click();
  await expect(page.locator('.fighter')).toHaveCount(2);
  await program.shot('fight-order');

  await page.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(page.locator('.fighter.active')).toContainText('Vex');
  await program.shot('fight-turn');
});
