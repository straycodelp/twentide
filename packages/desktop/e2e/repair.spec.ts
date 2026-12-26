// Repair by hand: the DM corrects a value where it is shown; a player asks, and the DM decides.
import { campaignWithCharacter, either, expect, openPlayer, test, openOverview, openSection } from './app.ts';

test('repair: the DM corrects a computed number and a stored one, and the history says so', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  const head = page.locator('.sheet-head');
  await head.locator('.explain-button').filter({ hasText: /^(Armor class|Classe armatura|CA)/ }).first().click();
  await page.getByRole('dialog').getByLabel(either('Corrected value', 'Valore corretto')).fill('19');
  await page.getByRole('dialog').getByLabel(either('Why \\(optional\\)', 'Perché \\(facoltativo\\)')).fill('shield spell');
  await program.shot('repair-panel');
  await page.getByRole('dialog').getByRole('button', { name: /^(Correct|Correggi) / }).click();
  await expect(head.locator('.forced-mark')).toHaveCount(1);
  await head.locator('.explain-button').filter({ hasText: /^(Initiative|Iniziativa)/ }).first().click();
  await expect(page.getByRole('dialog').locator('.total')).toBeVisible();
  await program.shot('repair-breakdown');
  await page.keyboard.press('Escape');

  // What a forced number is computed from changes: the sheet warns.
  await page.getByRole('tab', { name: /^(Abilities|Caratteristiche)/ }).click();
  await page.locator('.explain-button').filter({ hasText: /^(DEX|DES)/ }).first().click();
  await page.getByRole('dialog').getByLabel(either('Corrected value', 'Valore corretto')).fill('18');
  await page.getByRole('dialog').getByRole('button', { name: /^(Correct|Correggi) / }).click();
  await expect(head.locator('.forced-mark')).toHaveCount(1);
  await program.shot('repair-warning');

  // A skill's proficiency level, apart from its number.
  await page.getByRole('tab', { name: /^(Abilities|Caratteristiche)/ }).click();
  await page.locator('.explain-button').filter({ hasText: /^(Perception|Percezione)/ }).first().click();
  await page.getByRole('dialog').getByRole('combobox', { name: either('Proficiency', 'Competenza') }).selectOption({ index: 3 });
  await program.shot('repair-level');
  await page.getByRole('dialog').getByRole('button', { name: either('Correct the proficiency', 'Correggi la competenza') }).click();
  await expect(page.locator('.explain-button').filter({ hasText: /^(Perception|Percezione)/ }).getByRole('img', { name: either('Expertise', 'Maestria') })).toBeVisible();

  // Stored values are corrected while the sheet is edited.
  await head.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await openOverview(page);
  await page.getByRole('button', { name: /^(Correct|Correggi) (Temp HP|Temporanei|PF temp)/ }).first().click();
  await page.getByRole('dialog').getByLabel(either('Corrected value', 'Valore corretto')).fill('5');
  await page.getByRole('dialog').getByRole('button', { name: /^(Correct|Correggi) / }).click();
  await program.shot('repair-stored');

  await openSection(page, /Cronologia|History|Attività|Activity/);
  await expect(page.getByText(/shield spell/)).toBeVisible();
  await expect(page.getByText(/(from|da) 0 (to|a) 5/)).toBeVisible();
  await program.shot('repair-history');
});

test('repair: a player asks to correct, and it waits for the DM', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  // On a narrow window who waits is above the invitation.
  await expect(dm.getByRole('button', { name: /Ammetti|Admit/ })).toBeVisible();
  const size = dm.viewportSize();
  await dm.setViewportSize({ width: 390, height: 844 });
  expect((await dm.getByRole('button', { name: /Ammetti|Admit/ }).boundingBox())?.y).toBeLessThan((await dm.locator('img.qr').boundingBox())?.y ?? 0);
  await program.shot('repair-waiting-narrow');
  if (size) await dm.setViewportSize(size);
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  await player.locator('.sheet-head .explain-button').filter({ hasText: /^(Speed|Velocità)/ }).first().click();
  await player.getByRole('dialog').getByLabel(either('Corrected value', 'Valore corretto')).fill('40');
  await player.getByRole('dialog').getByRole('button', { name: /^(Ask to correct|Chiedi di correggere) / }).click();
  await expect(player.getByRole('status')).toBeVisible();
  await program.shot('repair-asked', player);
  await player.keyboard.press('Escape');
  await expect(player.locator('.sheet-head .asked-mark')).toHaveCount(1);
  await program.shot('repair-waiting', player);

  // The DM is told where they are, in words that stand alone, and can approve from there.
  const notice = dm.locator('.toast', { hasText: /30 → 40/ });
  await expect(notice).toBeVisible();
  await program.shot('repair-notice');
  await openSection(dm, /Richieste|Requests/);
  await expect(dm.getByRole('heading', { name: /30 → 40/ })).toBeVisible();
  await expect(notice).toHaveCount(0);
  await program.shot('repair-request');

  await openSection(dm, /Personaggi|Characters/);
  await player.locator('.sheet-head .explain-button').filter({ hasText: /^(Initiative|Iniziativa)/ }).first().click();
  await player.getByRole('dialog').getByLabel(either('Corrected value', 'Valore corretto')).fill('9');
  await player.getByRole('dialog').getByRole('button', { name: /^(Ask to correct|Chiedi di correggere) / }).click();
  await dm.locator('.toast', { hasText: /→ 9/ }).getByRole('button', { name: either('Approve', 'Approva') }).click();
  await expect(player.locator('.sheet-head .asked-mark')).toHaveCount(1);
});
