// The DM adds a pack from a file while a phone is at the table: the phone gets it.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

const pack = {
  format: 1,
  id: 'table',
  version: '1.0.0',
  title: { en: 'Table pack', it: 'Pacchetto del tavolo' },
  licence: 'private',
  visibility: 'players',
  languages: ['it'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: { 'table:species/mothfolk': { kind: 'species', text: { it: { name: 'Falene' } }, data: {} } },
};

test('packs: the DM adds one from a file, and the phones receive it', async ({ program }) => {
  const { app, page: dm } = program;
  await campaignWithCharacter(program);
  const file = join(tmpdir(), `twentide-e2e-pack-${process.pid}.twentide.json`);
  writeFileSync(file, JSON.stringify(pack));
  // The system's file dialog cannot be driven: it answers with this file.
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
  }, file);

  await openSection(dm, either('Players', 'Giocatori'));
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();

  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await dm.getByRole('button', { name: either('Add a pack…', 'Aggiungi un pacchetto…') }).click();
  await program.shot('packs-confirm');
  await dm.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await expect(dm.locator('li', { hasText: /Table pack|Pacchetto del tavolo/ })).toBeVisible();
  await program.shot('packs-added');

  // The phone comes back by itself to the reopened table and stores the new pack beside the SRD.
  const stored = () => player.evaluate(() => new Promise<number>((done) => {
    const opening = indexedDB.open('twentide');
    opening.addEventListener('success', () => {
      const keys = opening.result.transaction('kv').objectStore('kv').getAllKeys();
      keys.addEventListener('success', () => done(keys.result.filter((k) => String(k).startsWith('pack:')).length));
    });
  }));
  await expect.poll(stored, { timeout: 30_000 }).toBe(2);
  await openSection(dm, either('Characters', 'Personaggi'));
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  // The same file again is refused.
  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await dm.getByRole('button', { name: either('Add a pack…', 'Aggiungi un pacchetto…') }).click();
  await expect(dm.getByText(/already in the campaign|già nella campagna/)).toBeVisible();

  // Nothing uses it, so it goes.
  await dm.getByRole('button', { name: either('Remove', 'Rimuovi') }).click();
  await program.shot('packs-remove');
  await dm.getByRole('alertdialog').getByRole('button', { name: either('Remove', 'Rimuovi') }).click();
  await expect(dm.locator('li', { hasText: /Table pack|Pacchetto del tavolo/ })).toHaveCount(0);
});
