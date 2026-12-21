// Experience points: the setting, points given to the party, a level that falls due, and the share of a fight.
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

test('experience: the setting, points for the party, the level due, and the sheet', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Campagna|Campaign/);
  await page.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await program.shot('experience-setting');

  await openSection(page, /Personaggi|Characters/);
  await page.getByRole('button', { name: either('Give experience', 'Dai esperienza') }).click();
  await page.getByRole('dialog').getByLabel(either('Points for everyone', 'Punti per tutti')).fill('350');
  await program.shot('experience-give');
  await page.getByRole('dialog').getByRole('button', { name: /^(Give to|Dai a) 1/ }).click();
  await expect(page.locator('button', { hasText: 'Vex' }).first()).toContainText(/350 (XP|PE)/);
  await expect(page.locator('button', { hasText: 'Vex' }).first()).toContainText(/Level due|Livello dovuto/);
  await program.shot('experience-card');

  await page.getByRole('button', { name: /Level up those due|Fai salire chi ha il livello dovuto/ }).click();
  await program.shot('experience-levels');
  await page.keyboard.press('Escape');

  await page.locator('button', { hasText: 'Vex' }).first().click();
  await expect(page.locator('.sheet-head')).toContainText(/350 (XP|PE)/);
  await page.locator('.sheet-head').getByRole('button', { name: /^(Correct|Correggi) / }).last().click();
  await program.shot('experience-sheet');
});

test('experience: a fight proposes the share of its monsters', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Campagna|Campaign/);
  await page.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await openSection(page, /Battaglia|Combat/);
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');
  await page.getByLabel(either('From the manual', 'Dal manuale')).check();
  await page.getByLabel(/Search monsters|Cerca/).first().fill('goblin');
  await page.getByRole('combobox').first().selectOption({ label: 'Goblin Boss' });
  await page.getByRole('button', { name: either('Add the monster', 'Aggiungi il mostro') }).click();
  await page.getByRole('button', { name: /End the fight|Termina/ }).click();
  await expect(page.getByText(/monsters are worth|I mostri valgono/)).toBeVisible();
  await program.shot('experience-end');
});

test('experience: a player sees the total and the next threshold on their own sheet', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  await openSection(dm, /Campagna|Campaign/);
  await dm.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await openSection(dm, /Giocatori|Players/);
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await openSection(dm, /Personaggi|Characters/);
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText(/0 (XP|PE)/);
  await expect(player.locator('.sheet-head')).toContainText(/next level at 300|prossimo livello a 300/);
  await program.shot('experience-player', player);
});
