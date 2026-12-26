// Encounters: the DM prepares several, and launches one at a time into combat.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openSection, test } from './app.ts';

const ENCOUNTERS = /Incontri|Encounters/;

async function prepare(page: Page, name: string, monster: string): Promise<void> {
  await page.getByRole('button', { name: either('New encounter', 'Nuovo incontro') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Name of the encounter|Nome dell’incontro/).fill(name);
  await dialog.getByLabel(/Nome del mostro|Name of the monster/).fill(monster);
  await dialog.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await dialog.getByRole('button', { name: /^(Increase|Aumenta)/ }).click();
}

test('encounters: prepare two, launch one, and the other waits for its end', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, ENCOUNTERS);
  await program.shot('encounters-empty');

  await prepare(page, 'Ambush at the Mill', 'Goblin');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('ogr');
  await dialog.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await dialog.getByRole('button', { name: /^(Hide|Nascondi)/ }).last().click();
  await program.shot('encounters-form');
  await dialog.getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(dialog).toHaveCount(0);
  await prepare(page, 'The Drowned Chapel', 'Wolf');
  await dialog.getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(page.locator('.encounter')).toHaveCount(2);

  const mill = page.locator('.encounter', { hasText: 'Ambush at the Mill' });
  const chapel = page.locator('.encounter', { hasText: 'The Drowned Chapel' });
  await mill.getByRole('button', { name: either('Launch', 'Lancia') }).click();
  await program.shot('encounters-launch');
  await dialog.getByRole('button', { name: either('Launch', 'Lancia') }).click();
  await expect(page.locator('.fight-name')).toHaveText('Ambush at the Mill');
  await expect(page.locator('.fighter')).toHaveCount(4);
  await expect(page.locator('.fighter', { hasText: 'Goblin 2' })).toHaveCount(1);
  await program.shot('encounters-fight');

  await openSection(page, ENCOUNTERS);
  await expect(chapel.getByRole('button', { name: either('Launch', 'Lancia') })).toBeDisabled();
  await program.shot('encounters-live');
  await page.setViewportSize({ width: 390, height: 800 });
  await program.shot('encounters-phone');
  await page.setViewportSize({ width: 1280, height: 860 });
  await mill.getByRole('button', { name: either('Go to combat', 'Vai alla battaglia') }).click();
  await page.getByRole('button', { name: either('End the fight', 'Termina la battaglia') }).click();
  await page.keyboard.press('Enter');

  // The first is concluded, after the one still to fight, and can be launched again; the second can go in now.
  await openSection(page, ENCOUNTERS);
  await expect(mill).toContainText(/Concluded|Concluso/);
  await expect(page.locator('.encounter').last()).toContainText('Ambush at the Mill');
  await expect(mill.getByRole('button', { name: either('Launch again', 'Lancia di nuovo') })).toBeEnabled();
  await program.shot('encounters-concluded');
  await chapel.getByRole('button', { name: either('Launch', 'Lancia') }).click();
  await dialog.getByRole('button', { name: either('Launch', 'Lancia') }).click();
  await expect(page.locator('.fight-name')).toHaveText('The Drowned Chapel');

  await openSection(page, ENCOUNTERS);
  await mill.getByRole('button', { name: either('Remove', 'Togli') }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.encounter')).toHaveCount(1);
  // The end of the fight may still have its own notice.
  await page.locator('.toast', { hasText: /Encounter removed|Incontro tolto/ }).getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(page.locator('.encounter')).toHaveCount(2);
});
