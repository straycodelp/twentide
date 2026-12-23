// Items a feature makes: brewed from the sheet, given to a companion, and gone at the long rest of who made them.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openSection, test, skipWithoutFiles } from './app.ts';

const item = (name: string, desc: string) => ({ kind: 'item', text: { en: { name, desc } }, data: {} });
const pack = {
  kind: 'pack', format: 2, id: 'table', version: '1.0.0', title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['en'], requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'table:species/brewer': { kind: 'species', text: { en: { name: 'Brewer' } }, data: { size: 'medium', speed: 30 }, effects: [{ type: 'trait', id: 'table:trait/brews' }] },
    'table:trait/brews': {
      kind: 'trait', text: { en: { name: 'Morning Brews', desc: 'You brew three vials after a long rest.' } }, data: {}, effects: [{ type: 'uses', term: 3, recharge: 'long' }],
      use: { makes: { items: ['table:item/tonic', 'table:item/venom'], slot: 1 } },
    },
    'table:item/tonic': item('Bright Tonic', 'Who drinks it regains 2d4 hit points.'),
    'table:item/venom': item('Slow Venom', 'It coats one weapon for a minute.'),
  },
};

async function addPack(page: Page, choose: (file: string) => Promise<void>): Promise<void> {
  const file = join(tmpdir(), `twentide-e2e-makes-${process.pid}.twentide.json`);
  writeFileSync(file, JSON.stringify(pack));
  await choose(file);
  await openSection(page, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await page.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await page.getByRole('button', { name: either('Add a pack…', 'Aggiungi un pacchetto…') }).click();
  await page.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await expect(page.locator('li', { hasText: 'Table pack' })).toBeVisible();
}

test('makes: vials brewed, given, and gone at the rest of who made them', async ({ program }) => {
  skipWithoutFiles();
  const { app, page } = program;
  await campaignWithCharacter(program);
  await addPack(page, (file) => app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
  }, file));
  await openSection(page, either('Characters', 'Personaggi'));
  await page.getByRole('button', { name: /Nuovo|New/ }).first().click();
  const create = page.getByRole('dialog');
  await create.locator('input').first().fill('Ivo');
  await create.locator('select').filter({ has: page.locator('option[value="table:species/brewer"]') }).selectOption('table:species/brewer');
  const select = create.locator('label', { hasText: /^(Classe|Class)/ }).locator('select');
  await select.selectOption(await select.locator('option', { hasText: /^(Druid|Druido)$/ }).getAttribute('value'));
  await create.locator('button[type=submit]').click();
  await expect(page.locator('.sheet-head')).toContainText('Ivo');

  const inventory = () => page.getByRole('tab', { name: either('Inventory', 'Inventario') }).click();
  const open = async () => {
    await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
    await page.getByRole('button', { name: either('Make with Morning Brews', 'Crea con Morning Brews') }).first().click();
  };
  const dialog = page.getByRole('dialog');
  const more = (name: string) => dialog.getByRole('group', { name }).getByRole('button').last();
  const make = dialog.getByRole('button', { name: either('Make', 'Crea') });

  await open();
  await expect(make).toBeDisabled();
  await more('Bright Tonic').click();
  await more('Bright Tonic').click();
  await more('Slow Venom').click();
  await expect(more('Slow Venom')).toBeDisabled();
  await program.shot('makes-dialog');
  await make.click();
  await expect(dialog).toHaveCount(0);

  // With no use left, a slot makes one more.
  await open();
  await expect(dialog.getByRole('radio', { name: /Level 1 slot|Slot di livello 1/ })).toBeChecked();
  await more('Slow Venom').click();
  await expect(more('Slow Venom')).toBeDisabled();
  await program.shot('makes-slot');
  await make.click();

  await inventory();
  const tonic = page.getByRole('listitem').filter({ hasText: 'Bright Tonic' });
  await expect(tonic).toContainText(/until a long rest|fino al riposo lungo/);
  await tonic.getByRole('button', { name: either('Give', 'Dai') }).click();
  await dialog.locator('select').selectOption({ label: 'Vex' });
  await dialog.getByRole('button', { name: either('Give', 'Dai') }).click();
  await program.shot('makes-inventory');

  await page.getByRole('button', { name: either('Long rest', 'Riposo lungo') }).click();
  await expect(dialog).toContainText(/Bright Tonic, Slow Venom ×2/);
  await program.shot('makes-rest');
  await dialog.getByRole('button', { name: /Concludi il riposo|Finish the long/ }).click();
  await expect(tonic).toHaveCount(0);

  // The one given is gone too.
  await openSection(page, either('Characters', 'Personaggi'));
  await page.locator('button', { hasText: 'Vex' }).first().click();
  await inventory();
  await expect(page.getByText(either('Nothing carried.', 'Non porta niente.'))).toBeVisible();
});
