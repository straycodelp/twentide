// Heroic Inspiration: the DM gives it, the player sees the mark filled and uses it, or asks for it.
import { campaignWithCharacter, either, expect, openPlayer, openSection, test } from './app.ts';

const HAS = /(you have it|ce l’hai)$/;
const NONE = /(: none|non ce l’hai)$/;

test('inspiration: given by the DM, used by the player, asked for', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page: dm } = program;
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

  await openSection(player, /Personaggio|Character/);
  const mine = player.getByRole('button', { name: NONE });
  await expect(mine).toBeVisible();

  await dm.getByRole('button', { name: NONE }).click();
  await dm.getByRole('button', { name: either('Give inspiration', 'Dai ispirazione') }).click();
  await expect(dm.getByRole('button', { name: HAS })).toBeVisible();
  await expect(player.getByRole('button', { name: HAS })).toBeVisible();
  await program.shot('inspiration-player', player);
  await openSection(dm, /Personaggi|Characters/);
  await program.shot('inspiration-party');

  await player.getByRole('button', { name: HAS }).click();
  await program.shot('inspiration-use', player);
  await player.getByRole('button', { name: either('Use it', 'Usala') }).click();
  await expect(mine).toBeVisible();

  await mine.click();
  await program.shot('inspiration-ask', player);
  await player.getByRole('button', { name: either('Ask the DM', 'Chiedi al DM') }).click();
  await mine.click();
  await expect(player.getByRole('dialog')).toContainText(/waiting for the DM|in attesa del DM/);
});
