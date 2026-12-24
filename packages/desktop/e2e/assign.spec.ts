// Giving characters to players from the Players screen.
import { campaignWithCharacter, either, expect, test, deskState, deskSubmit } from './app.ts';

test('players: a character is given and taken back on the player’s row', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program);
  await deskSubmit(page, 'addMember', { person: 'QWxpY2VBbGljZUFsaWNlQQ', name: 'Alice' });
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

test('players: with no characters in the campaign, one is created for the player on the row', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program);
  await deskSubmit(page, 'addMember', { person: 'QWxpY2VBbGljZUFsaWNlQQ', name: 'Alice' });
  const row = page.locator('li', { hasText: 'Alice' });
  const create = row.getByRole('button', { name: either('Create a character for Alice', 'Crea un personaggio per Alice') });
  await page.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  await expect(row).toBeVisible();
  await expect(create).toHaveCount(0);

  // An archived character cannot be given: it does not count.
  const [character] = Object.keys((await deskState(page)).characters);
  await deskSubmit(page, 'archiveCharacter', { character });
  await expect(create).toBeVisible();
  await program.shot('players-no-characters');
  await page.setViewportSize({ width: 390, height: 800 });
  await create.scrollIntoViewIfNeeded();
  await program.shot('players-no-characters-narrow');

  await create.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('label', { hasText: /^(Played by|Giocato da)/ }).locator('select')).toHaveValue('QWxpY2VBbGljZUFsaWNlQQ');
  await program.shot('players-create-narrow');
  await page.setViewportSize({ width: 1280, height: 860 });
  await program.shot('players-create');
  await dialog.getByLabel(either('Name', 'Nome')).fill('Nim');
  await dialog.getByRole('button', { name: either('Create character', 'Crea personaggio') }).click();
  await expect(row.getByRole('button', { name: either('Remove Nim from Alice', 'Togli Nim a Alice') })).toBeVisible();
  await expect(create).toHaveCount(0);
});
