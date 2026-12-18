// Giving characters to players from the Players screen.
import { campaignWithCharacter, either, expect, test } from './app.ts';

test('players: a character is given and taken back on the player’s row', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program);
  await page.evaluate(() => (window as unknown as { twentide: { submit: (type: string, args: unknown) => Promise<unknown> } }).twentide.submit('addMember', { person: 'QWxpY2VBbGljZUFsaWNlQQ', name: 'Alice' }));
  await page.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();

  const row = page.locator('li', { hasText: 'Alice' });
  const add = row.getByLabel(either('Add a character to Alice', 'Aggiungi un personaggio a Alice'));
  await add.selectOption({ label: 'Vex' });
  const remove = row.getByRole('button', { name: either('Remove Vex from Alice', 'Togli Vex a Alice') });
  await expect(remove).toBeVisible();
  // The cross is drawn: the button's padding once squeezed it to nothing.
  expect((await remove.locator('svg').boundingBox())?.width).toBeGreaterThan(10);
  // Nobody else is left to give.
  await expect(add).toHaveCount(0);
  await program.shot('players-assigned');

  await remove.click();
  await expect(add).toBeVisible();
});
