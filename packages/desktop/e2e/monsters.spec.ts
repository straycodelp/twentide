// Monsters in a fight: numbered copies with their armor class and hit points, damage to several at once, the band.
import { campaignWithCharacter, either, expect, openAdding, openTargets, test } from './app.ts';

test('monsters: copies, damage to two at once, and the band', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');

  await openAdding(page);
  await page.getByLabel(/Nome del mostro|Name of the monster/).fill('Goblin');
  await page.getByLabel(/^(Armor class|Classe armatura)$/).fill('15');
  await page.getByLabel(/^(Hit points|Punti ferita)$/).fill('10');
  await page.getByRole('button', { name: /^(Increase|Aumenta)/ }).first().click();
  await page.getByRole('button', { name: /^(Increase|Aumenta)/ }).first().click();
  await page.getByLabel(/Players see|I giocatori vedono/).selectOption('band');
  await page.getByRole('button', { name: either('Add monster or NPC', 'Aggiungi mostro o PNG') }).click();
  await expect(page.locator('.fighter', { hasText: /Goblin [123]/ })).toHaveCount(3);
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/AC 15|CA 15/);
  await program.shot('monsters-added');

  await page.getByRole('checkbox', { name: /Goblin 1/ }).check();
  await page.getByRole('checkbox', { name: /Goblin 2/ }).check();
  await openTargets(page);
  await page.getByLabel(/^(The same for all|Uguale per tutti)$/).fill('6');
  await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/4\/10/);
  await expect(page.locator('.fighter', { hasText: 'Goblin 3' })).toContainText(/10\/10/);
  await program.shot('monsters-hurt');

  await page.getByRole('checkbox', { name: /Goblin 1/ }).check();
  await openTargets(page);
  await page.getByLabel(/^(The same for all|Uguale per tutti)$/).fill('4');
  await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(page.locator('.fighter', { hasText: 'Goblin 1' })).toContainText(/0\/10/);

  const narrow = async (name: string): Promise<void> => {
    for (const [width, height] of [[390, 800], [820, 1000]] as const) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth);
      expect(overflow, `the order at ${width} scrolls sideways`).toBeLessThanOrEqual(0);
      await expect(page.getByRole('heading', { name: either('Damage and healing', 'Danni e cure') })).toHaveCount(1);
      await program.shot(`${name}-${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 860 });
  };
  await narrow('monsters-rolling');

  await page.getByRole('button', { name: /Roll left|Tira mancanti/ }).click();
  await expect(page.getByRole('button', { name: /Roll left|Tira mancanti/ })).toBeDisabled();
  await page.getByRole('button', { name: /Begin round|Inizia il round/ }).click();
  await page.waitForSelector('.fighter.active');
  await program.shot('monsters-running');
  await narrow('monsters-running');
});
