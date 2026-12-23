// A feature used from the sheet: its cost taken and its effect put on, then taken back together.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignWithCharacter, either, expect, openSection, test, skipWithoutFiles, openOverview } from './app.ts';

const option = (name: string, ac: number) => ({
  kind: 'option', parent: 'table:trait/forms', text: { en: { name } }, data: {}, rules: { effects: [{ type: 'modifier', target: 'ac', value: ac }] },
});

/** Invented: a species whose trait has two forms, one on at a time. */
const pack = {
  kind: 'pack', format: 1, id: 'table', version: '1.0.0', title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'table:species/shaper': { kind: 'species', text: { en: { name: 'Shaper' } }, data: { size: 'medium', speed: 30 }, rules: { effects: [{ type: 'trait', id: 'table:trait/forms' }] } },
    'table:trait/forms': { kind: 'trait', text: { en: { name: 'Forms' } }, data: { modes: { pays: 'start', duration: { rounds: 10, at: 'end' } } }, rules: { effects: [{ type: 'uses', term: 2, recharge: 'long' }] } },
    'table:option/stone': option('Stone form', 2),
    'table:option/wind': option('Wind form', 1),
  },
};

test('features: a form is chosen, replaced for free and taken back', async ({ program }) => {
  skipWithoutFiles();
  const { app, page } = program;
  await campaignWithCharacter(program);
  const file = join(tmpdir(), `twentide-e2e-forms-${process.pid}.twentide.json`);
  writeFileSync(file, JSON.stringify(pack));
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
  }, file);
  await openSection(page, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await page.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await page.getByRole('button', { name: either('Add a pack…', 'Aggiungi un pacchetto…') }).click();
  await page.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await expect(page.locator('li', { hasText: 'Table pack' })).toBeVisible();

  await openSection(page, either('Characters', 'Personaggi'));
  await page.getByRole('button', { name: /Nuovo|New/ }).first().click();
  const create = page.getByRole('dialog');
  await create.locator('input').first().fill('Ivo');
  await create.locator('select').filter({ has: page.locator('option[value="table:species/shaper"]') }).selectOption('table:species/shaper');
  await create.locator('button[type=submit]').click();
  await expect(page.locator('.sheet-head')).toContainText('Ivo');

  const armor = page.locator('button.explain-button', { hasText: /Armor class|Classe armatura/ });
  const before = Number(/\d+/.exec(await armor.innerText())?.[0]);
  await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  const useForms = page.getByRole('button', { name: either('Use Forms', 'Usa Forms') });
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: either('Use', 'Usa') });

  // Closed without using it.
  await useForms.click();
  await dialog.getByRole('button', { name: either('Close', 'Chiudi') }).click();
  await expect(dialog).toHaveCount(0);

  await useForms.click();
  await dialog.getByRole('radio', { name: /Stone form/ }).check();
  await program.shot('use-form');
  await confirm.click();
  await expect(armor).toContainText(String(before + 2));

  await useForms.click();
  await expect(dialog).toContainText(/Nothing to spend|Niente da spendere/);
  await dialog.getByRole('radio', { name: /Wind form/ }).check();
  await program.shot('change-form');
  await confirm.click();
  await expect(armor).toContainText(String(before + 1));

  // The menu entry of the section already open goes back to the list.
  await openSection(page, either('Characters', 'Personaggi'));
  await expect(page.locator('.sheet')).toHaveCount(0);
});

test('features: rage is used from the sheet and changes it', async ({ program }) => {
  await campaignWithCharacter(program, 'Brom', /Barbarian|Barbaro/);
  const { page } = program;
  const uses = page.getByRole('group', { name: either('Rage', 'Ira') }).first();
  await openOverview(page);
  await expect(uses).toContainText('0/ 2');

  await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  await page.getByRole('button', { name: either('Use Rage', 'Usa Ira') }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: either('Put it in effect on…', 'Metti in effetto su…') })).toBeChecked();
  await program.shot('use-feature');
  await dialog.getByRole('button', { name: either('Use', 'Usa') }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openOverview(page);
  await expect(uses).toContainText('1/ 2');

  await page.getByRole('tab', { name: either('Abilities and skills', 'Caratteristiche e abilità') }).click();
  await expect(page.getByText(either('Resistant to', 'Resistenza a'))).toBeVisible();
  await program.shot('raging');
});
