// The spells of a wizard: learning, preparing, and casting from the sheet.
import { campaignWithCharacter, either, expect, openPlayer, test } from './app.ts';

test('spells: a wizard learns, prepares and casts', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await program.shot('spells-empty');

  // The first picker holds the cantrips, the second the spellbook.
  const learn = page.getByRole('button', { name: either('Learn', 'Impara') });
  await learn.nth(0).click();
  await expect(page.locator('.cast h5').first()).toContainText(/1 (of|su) 3/);
  await learn.nth(1).click();
  await expect(page.locator('.cast h5').nth(1)).toContainText(/1 (of|su) 6/);

  // One day's preparation is one command.
  await page.getByText(/Cambia la preparazione|Change preparation/).click();
  await page.locator('.cast details input[type=checkbox]').first().check();
  await program.shot('spells-preparing');
  await page.locator('.cast details').getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(page.locator('.cast h5').nth(2)).toContainText(/1 (of|su) 4/);

  // The cantrip is ready, and so is the prepared spell: cast it with a slot.
  const ready = page.locator('.cast ul.list').last();
  await ready.locator('li', { hasText: /Level 1|Livello 1/ }).getByRole('button', { name: /^(Cast|Lancia) / }).click();
  await page.locator('.cast-panel').scrollIntoViewIfNeeded();
  await program.shot('spells-casting');
  await page.locator('.cast-panel').getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(page.locator('.cast-panel')).toHaveCount(0);

  // The slot is spent: the slots, beside the header, show one of two left.
  await expect(page.getByRole('group', { name: /(Level|Livello) 1: 1 (of|su) 2/ })).toBeVisible();
  await program.shot('spells-cast');
});

test('spells: a player on a phone sees the spellbook without sideways scrolling', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  await player.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await player.getByRole('button', { name: either('Learn', 'Impara') }).nth(1).click();
  await expect(player.locator('.cast h5').nth(1)).toContainText(/1 (of|su) 6/);
  await program.shot('spells-phone', player);
  const sideways = await player.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways, 'the phone scrolls sideways').toBe(false);
});

test('slots: the clicked one and those after it are spent, and given back the same way', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  const row = page.getByRole('group', { name: /(Level|Livello) 1: \d (of|su) 2/ });
  await row.getByRole('button').nth(0).click();
  await expect(row).toHaveAccessibleName(/0 (of|su) 2/);
  await row.getByRole('button').nth(0).click();
  await expect(row).toHaveAccessibleName(/1 (of|su) 2/);
  await row.getByRole('button').nth(1).click();
  await expect(row).toHaveAccessibleName(/2 (of|su) 2/);
  await row.getByRole('button').nth(1).click();
  await expect(row).toHaveAccessibleName(/1 (of|su) 2/);
  await program.shot('slots-one-spent');
});
