// The choices of a character: the to-do list on the sheet, the dialogs, and the level in the head.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openPlayer, test } from './app.ts';

const row = (window: Page, title: RegExp) => window.locator('.choices li', { hasText: title });
const dialog = (window: Page) => window.getByRole('dialog');
const SKILLS = /(Ladro|Rogue): (abilità|skills)/;
const SUBCLASS = /(Ladro|Rogue): (sottoclasse|subclass)/;
const IMPROVEMENT = /Aumento dei punteggi|Ability score improvement/;
const LANGUAGES = /^(Linguaggi|Languages)/;

async function addLevel(window: Page, total: number): Promise<void> {
  await window.locator('.sheet-head').getByRole('button', { name: either('Level up', 'Sali di livello') }).click();
  await dialog(window).getByRole('button', { name: either('Add level', 'Aggiungi livello') }).click();
  await expect(window.locator('.sheet-head')).toContainText(new RegExp(`(Level|Livello) ${total}`));
}

test('choices: the DM makes them after each level, a player picks the subclass that is due', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program, 'Vex', /^(Ladro|Rogue)$/);
  await program.shot('choices-todo');

  await row(dm, SKILLS).getByRole('button').click();
  const boxes = dialog(dm).getByRole('checkbox');
  for (let i = 0; i < 4; i++) await boxes.nth(i).check();
  await expect(boxes.nth(4)).toBeDisabled();
  await program.shot('choices-dialog');
  await dialog(dm).getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(row(dm, SKILLS)).toHaveCount(0);

  for (const total of [2, 3, 4]) await addLevel(dm, total);
  await expect(row(dm, SUBCLASS)).toBeVisible();

  await row(dm, IMPROVEMENT).getByRole('button').click();
  await dialog(dm).getByRole('checkbox').nth(1).check();
  await program.shot('choices-improvement');
  await dialog(dm).getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(row(dm, IMPROVEMENT)).toHaveCount(0);

  // While editing, what was chosen can be changed or taken back.
  await dm.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await expect(row(dm, SKILLS)).toBeVisible();
  await program.shot('choices-edit');
  await row(dm, IMPROVEMENT).getByRole('button', { name: /^(Remove|Togli)/ }).click();
  await dm.getByRole('button', { name: either('Done', 'Fine') }).click();
  await expect(row(dm, IMPROVEMENT)).toBeVisible();

  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const player = await openPlayer(program, (await dm.locator('img.qr').getAttribute('data-url')) ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');
  await program.shot('choices-player', player);

  // A choice of their own applies at once.
  await row(player, LANGUAGES).first().getByRole('button').click();
  await dialog(player).getByRole('checkbox').first().check();
  await program.shot('choices-player-dialog', player);
  await dialog(player).getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(dialog(player)).toHaveCount(0);

  // So is the subclass that is due: changing it later is a correction, which waits for the DM.
  await row(player, SUBCLASS).getByRole('button').click();
  await dialog(player).getByRole('radio').first().check();
  await dialog(player).getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(row(player, SUBCLASS)).toHaveCount(0);
  // Chosen, it is named beside its class, on the phone and on the DM's screen.
  await expect(player.locator('.sheet-head')).toContainText(/(Ladro|Rogue) 4 \(/);
  await expect(dm.locator('.sheet-head')).toContainText(/(Ladro|Rogue) 4 \(/);
  await program.shot('choices-subclass', player);

  const sideways = await player.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways, 'the phone scrolls sideways').toBe(false);
});
