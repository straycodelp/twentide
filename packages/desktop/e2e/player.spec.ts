// A player joins from a phone and plays a fight beside the DM.
import { campaignWithCharacter, either, expect, openPlayer, test } from './app.ts';

test('player: joins, is given a character, and plays their turn', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);

  // The address in the QR of the Players screen.
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = await dm.locator('img.qr').getAttribute('data-url');
  expect(url).toMatch(/^http/);

  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await program.shot('player-waiting', player);

  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();

  // The DM gives Vex to Alice.
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');
  await program.shot('player-sheet', player);

  // A fight: Alice rolls her own initiative, the DM begins round 1.
  await dm.locator('.menu-item', { hasText: /Combattimento|Combat/ }).click();
  await dm.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await player.locator('.menu-item', { hasText: /Combattimento|Combat/ }).click();
  await player.getByLabel(/Iniziativa|Initiative/).fill('18');
  await player.getByLabel(/Iniziativa|Initiative/).press('Enter');
  await expect(dm.locator('.initiative input').first()).toHaveValue('18');

  await dm.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(player.locator('.your-turn')).toContainText('Vex');
  await program.shot('player-your-turn', player);

  // Ending the turn wraps into round 2, since Vex is alone.
  await player.getByRole('button', { name: /Fine del mio turno|End my turn/ }).first().click();
  await expect(dm.locator('.fight-head')).toContainText(/Round 2/);
});

test('looks: the first screens, a new character and a sheet being edited', async ({ program }) => {
  const { page: dm } = program;
  await dm.waitForSelector('form');
  await program.shot('gate-new-campaign');
  await campaignWithCharacter(program);

  // The sheet just made is open: back to the cards.
  await dm.locator('.page').getByRole('button', { name: either('Characters', 'Personaggi') }).click();
  await dm.getByRole('button', { name: /Nuovo|New/ }).first().click();
  await dm.getByRole('dialog').locator('input').first().fill('Brin');
  await program.shot('new-character');
  await dm.getByRole('dialog').locator('button[type=submit]').click();
  await dm.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await program.shot('sheet-edit');

  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const player = await openPlayer(program, (await dm.locator('img.qr').getAttribute('data-url')) ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await program.shot('gate-join', player);
});
