// A character goes out to a file and comes back from it, as it would in another campaign.
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignWithCharacter, either, expect, openSection, test } from './app.ts';

test('a character is exported to a file and imported from it', async ({ program }) => {
  const { app, page } = program;
  await campaignWithCharacter(program);
  const path = join(tmpdir(), `twentide-e2e-character-${process.pid}.twentide.json`);
  // The system's dialog cannot be driven: the download goes straight to this file.
  const name = app.evaluate(({ session }, to) => new Promise<string>((done) => {
    session.defaultSession.once('will-download', (_event, item) => {
      item.setSavePath(to);
      item.once('done', () => done(item.getFilename()));
    });
  }), path);
  await page.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await page.getByRole('button', { name: either('Export…', 'Esporta…') }).click();
  expect(await name).toBe('vex.twentide.json');
  const file = JSON.parse(readFileSync(path, 'utf8')) as { characters: Record<string, unknown>[] };
  expect(file).toMatchObject({ kind: 'export', format: 1, characters: [{ name: 'Vex' }] });

  // Beside the good one, one from a pack this campaign does not have.
  writeFileSync(path, JSON.stringify({ ...file, characters: [...file.characters, { ...file.characters[0], name: 'Moth', species: 'far:species/mothfolk' }] }));
  await openSection(page, either('Characters', 'Personaggi'));
  await page.getByRole('button', { name: either('Characters', 'Personaggi') }).last().click();
  await page.locator('input[type=file]').setInputFiles(path);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('far:species/mothfolk')).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await expect(dialog.getByRole('checkbox').nth(1)).toBeDisabled();
  await program.shot('transfer-choose');
  await dialog.getByRole('button', { name: /^(Import 1|Importa 1)$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('button', { hasText: 'Vex' })).toHaveCount(2);
  await program.shot('transfer-arrived');

  writeFileSync(path, JSON.stringify({ kind: 'pack' }));
  await page.locator('input[type=file]').setInputFiles(path);
  await expect(dialog.getByText(/content pack|pacchetto di contenuti/)).toBeVisible();
});
