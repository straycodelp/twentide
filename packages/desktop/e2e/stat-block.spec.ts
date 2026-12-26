// A monster's stat block: opened from the add form, from its row and from the search, on a wide screen and a phone.
import { deskState, deskSubmit, either, expect, openAdding, openSection, test } from './app.ts';

test('stat block: read it from the add form, the row and the search', async ({ program }) => {
  const { page } = program;
  await page.waitForSelector('form');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill('La Rocca');
  await inputs.nth(1).fill('Sam');
  await page.locator('button[type=submit]').click();
  await page.waitForSelector('.shell');
  await openSection(page, /Battaglia|Combat/);
  await expect(page.getByRole('button', { name: either('Start without characters', 'Inizia senza personaggi') })).toBeVisible();
  await program.shot('stat-block-no-characters');

  await openSection(page, /Personaggi|Characters/);
  await page.getByRole('button', { name: either('New character', 'Nuovo personaggio') }).first().click();
  await page.getByRole('dialog').locator('input').first().fill('Vex');
  await page.getByRole('dialog').locator('button[type=submit]').click();
  await page.waitForSelector('.sheet');
  const vex = Object.keys((await deskState(page)).characters)[0] ?? '';
  await deskSubmit(page, 'addEffect', { targets: { [vex]: `eff_${'a'.repeat(22)}` }, effect: { source: { kind: 'entry', entry: 'srd52:spell/bless' }, cause: null, concentration: false, duration: null, lasts: 'removed' }, combat: null });

  await openSection(page, /Battaglia|Combat/);
  await page.getByRole('button', { name: either('Start the fight', 'Inizia la battaglia') }).click();
  await page.waitForSelector('.fight');
  await expect(page.locator('.fighter', { hasText: 'Vex' })).toContainText(/Bless|Benedizione/);

  await openAdding(page);
  await page.getByRole('checkbox', { name: /From the manual|Dal manuale/ }).check();
  await page.getByRole('searchbox', { name: /Search monsters|Cerca mostri/ }).fill('gobl');
  await page.getByRole('button', { name: either('Read the stat block', 'Leggi le statistiche') }).click();
  await expect(page.getByRole('dialog').locator('.stat-block')).toBeVisible();
  await program.shot('stat-block-add');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: either('Add monster or NPC', 'Aggiungi mostro o PNG') }).click();
  await openAdding(page);
  await page.getByLabel(/Nome del mostro|Name of the monster/).fill('Ombra');
  await page.getByRole('checkbox', { name: /From the manual|Dal manuale/ }).uncheck();
  await page.getByRole('button', { name: either('Add monster or NPC', 'Aggiungi mostro o PNG') }).click();

  // Its initiative is rolled with the bonus of the manual, not with zero.
  await expect(page.getByRole('spinbutton', { name: /^(Initiative bonus of|Bonus all’iniziativa di) Goblin/ })).toHaveValue('2');
  await page.getByRole('button', { name: /^(Stat block of|Statistiche di) Goblin/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.stat-block')).toBeVisible();
  await program.shot('stat-block-row');
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await dialog.locator('.stat-block').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await program.shot('stat-block-phone');
  await page.keyboard.press('Escape');
  await program.shot('stat-block-order-phone');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole('button', { name: /^(Stat block of|Statistiche di) Ombra/ }).click();
  await expect(dialog).toContainText(/Typed by hand|Inserito a mano/);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  await dialog.getByRole('searchbox').fill('drago rosso adulto');
  await dialog.getByRole('button', { expanded: false }).filter({ hasText: /Adult Red Dragon|Drago rosso adulto/ }).first().click();
  await expect(dialog.locator('.stat-block')).toBeVisible();
  await program.shot('stat-block-search');
  await page.keyboard.press('Escape');

  // A dialog opened inside another closes alone.
  await openSection(page, /Incontri|Encounters/);
  await page.getByRole('button', { name: either('New encounter', 'Nuovo incontro') }).click();
  await page.getByRole('dialog').getByRole('searchbox').fill('ogr');
  await page.getByRole('button', { name: either('Read the stat block', 'Leggi le statistiche') }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
});
