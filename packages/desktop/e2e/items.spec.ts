// Items in motion: loot in the stash, one item not identified, giving, coins, and charges rolled at a long rest.
import type { Locator, Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openItem, openPlayer, openSection, test, openOverview } from './app.ts';

const GIVE = either('Give', 'Dai');

/** Adds an item from the dialog opened inside `from`; `looks` is what it passes for. */
async function addItem(window: Page, from: Locator, name: RegExp, looks?: string): Promise<void> {
  await from.getByRole('button', { name: /Aggiungi un oggetto|Add an item/ }).click();
  const dialog = window.getByRole('dialog');
  if (looks) await dialog.getByRole('searchbox', { name: /Appare come|Looks like/ }).fill(looks);
  await dialog.getByRole('searchbox', { name: /Cerca oggetti|Search items/ }).fill(name.source.slice(0, 6));
  await dialog.getByRole('button', { name }).first().click();
  await expect(window.getByRole('dialog')).toHaveCount(0);
}

test('items: the stash, identifying, giving and the charges of a long rest', async ({ program }) => {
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
  await openSection(dm, /Personaggi|Characters/);

  const stash = dm.locator('section', { has: dm.getByRole('heading', { name: either('Party stash', 'Scorta del gruppo') }) }).last();
  // A wand that passes for a club, and some coins.
  await addItem(dm, stash, /Wand of Magic Missiles|Bacchetta dei dardi incantati/i, 'Club');
  await stash.getByLabel(either('Quantity', 'Quantità'), { exact: true }).fill('50');
  await stash.getByRole('button', { name: either('Gain', 'Ricevi') }).click();
  await expect(stash).toContainText(/Looks like|Appare come/);
  await program.shot('items-stash-dm');

  await openSection(player, /Gruppo|Party/);
  const phone = player.locator('section', { has: player.getByRole('heading', { name: either('Party stash', 'Scorta del gruppo') }) }).last();
  await expect(phone).toContainText(/Club|Randello/);
  await expect(phone).not.toContainText(/Wand|Bacchetta|Looks like|Appare come/);
  await expect(phone.getByRole('button', { name: either('Identify', 'Identifica') })).toHaveCount(0);
  await program.shot('items-stash-player', player);

  // The player takes the item and part of the coins.
  await phone.getByRole('listitem').getByRole('button', { name: GIVE }).click();
  await program.shot('items-give-player', player);
  await player.getByRole('dialog').getByRole('button', { name: GIVE }).click();
  await expect(phone.getByRole('listitem')).toHaveCount(0);
  await phone.getByLabel(either('Quantity', 'Quantità'), { exact: true }).fill('20');
  await phone.getByRole('button', { name: GIVE }).click();
  await player.getByRole('dialog').getByRole('button', { name: GIVE }).click();
  await expect(dm.locator('section', { has: dm.getByRole('heading', { name: either('Party stash', 'Scorta del gruppo') }) }).last()).toContainText('30');

  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Inventario|Inventory/ }).click();
  const item = dm.getByRole('listitem').filter({ hasText: /Wand of Magic Missiles|Bacchetta/i });
  await program.shot('items-inventory-dm');
  await openItem(item);
  await item.getByRole('button', { name: either('Identify', 'Identifica') }).click();
  await expect(item).not.toContainText(/Looks like|Appare come/);
  await item.getByRole('button', { name: either('Equip', 'Equipaggia') }).click();

  // Charges spent, then a long rest with the die rolled at the table.
  const charges = dm.getByRole('group', { name: /Wand of Magic Missiles|Bacchetta/i }).first();
  await openOverview(dm);
  await charges.getByRole('spinbutton').fill('5');
  await charges.getByRole('button', { name: either('Spend', 'Spendi') }).click();
  await expect(charges).toContainText('5/ 7');
  await dm.getByRole('button', { name: either('Long rest', 'Riposo lungo') }).click();
  const rest = dm.getByRole('dialog');
  const rolled = rest.getByRole('spinbutton');
  await rolled.fill('99');
  await expect(rest.getByRole('button', { name: /Concludi il riposo|Finish the long/ })).toBeDisabled();
  await rolled.fill('3');
  await program.shot('items-long-rest');
  await rest.getByRole('button', { name: /Concludi il riposo|Finish the long/ }).click();
  await expect(dm.getByRole('dialog')).toHaveCount(0);
  await expect(charges).toContainText('2/ 7');

  // Back to the stash, from the character.
  await dm.getByRole('tab', { name: /Inventario|Inventory/ }).click();
  await openItem(item);
  await item.getByRole('button', { name: GIVE }).click();
  await program.shot('items-give-dm');
  await dm.getByRole('dialog').getByRole('button', { name: GIVE }).click();
  await expect(item).toHaveCount(0);
});
