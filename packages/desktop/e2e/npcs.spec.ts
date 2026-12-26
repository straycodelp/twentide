// A character nobody plays: apart from the party, prepared in an encounter, hidden and shown in a fight beside a player's phone.
import { campaignWithCharacter, either, expect, openPlayer, openSection, openTargets, partyAction, test } from './app.ts';

test('npcs: apart from the party, prepared hidden, played by the DM and shown to a player', async ({ program }) => {
  const { page: dm } = program;
  const dialog = dm.getByRole('dialog');
  await campaignWithCharacter(program);

  await openSection(dm, /Giocatori|Players/);
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();

  // The NPC is made while Alice waits: only Vex is offered to her.
  await openSection(dm, /Personaggi|Characters/);
  await dm.getByRole('button', { name: either('Characters', 'Personaggi') }).last().click();
  await dm.getByRole('button', { name: either('New character', 'Nuovo personaggio') }).click();
  await dialog.getByLabel(either('Name', 'Nome')).fill('Mara');
  await dialog.locator('label', { hasText: /^(Classe|Class)/ }).locator('select').selectOption('srd52:class/cleric');
  await dialog.getByLabel(/^(Played by|Giocato da)/).selectOption('npc');
  await program.shot('npcs-new');
  await dialog.getByRole('button', { name: either('Create character', 'Crea personaggio') }).click();
  await dm.waitForSelector('.sheet');
  await openSection(dm, /Giocatori|Players/);
  const give = dm.locator('label', { hasText: /^(Character|Personaggio)/ }).locator('select');
  await expect(give.locator('option', { hasText: 'Vex' })).toHaveCount(1);
  await expect(give.locator('option', { hasText: 'Mara' })).toHaveCount(0);
  await give.selectOption({ label: 'Vex' });
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  await openSection(dm, /Personaggi|Characters/);
  if ((await dm.locator('.npcs').count()) === 0) await dm.getByRole('button', { name: either('Characters', 'Personaggi') }).last().click();
  await expect(dm.locator('.npcs')).toContainText('Mara');
  await expect(dm.locator('.npcs')).not.toContainText('Vex');
  await program.shot('npcs-roster');
  await partyAction(dm, either('Level up the party', 'Nuovo livello al gruppo'));
  await expect(dialog.getByRole('checkbox', { name: /Vex/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Mara/ })).not.toBeChecked();
  await program.shot('npcs-levels');
  await dm.keyboard.press('Escape');

  await openSection(dm, /Incontri|Encounters/);
  await dm.getByRole('button', { name: either('New encounter', 'Nuovo incontro') }).click();
  await dialog.getByLabel(/Name of the encounter|Nome dell’incontro/).fill('Ambush at the Mill');
  await dialog.getByLabel(/Nome del mostro|Name of the monster/).fill('Goblin');
  await dialog.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await dialog.getByLabel(/^(NPC with a character sheet|PNG con una scheda)/).selectOption({ label: 'Mara' });
  await dialog.getByRole('button', { name: either('Hide Mara from the players', 'Nascondi Mara ai giocatori') }).click();
  await program.shot('npcs-encounter');
  await dialog.getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(dialog).toHaveCount(0);
  // Changing the encounter keeps who is in it.
  await dm.locator('.encounter').getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await expect(dialog.getByRole('button', { name: either('Hide Mara from the players', 'Nascondi Mara ai giocatori') })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: either('Save', 'Salva') }).click();
  await dm.locator('.encounter').getByRole('button', { name: either('Launch', 'Lancia') }).click();
  await dialog.getByRole('button', { name: either('Launch', 'Lancia') }).click();

  const mara = dm.locator('.fighter', { hasText: 'Mara' });
  await expect(mara).toContainText(/Hidden|Nascosto/);
  for (const [name, value] of [['Mara', '20'], ['Vex', '15'], ['Goblin', '10']] as const) {
    const field = dm.getByLabel(either(`Initiative of ${name}`, `Iniziativa di ${name}`));
    await field.fill(value);
    await field.press('Enter');
    await expect(field).toHaveValue(value);
  }
  await dm.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  if ((dm.viewportSize()?.width ?? 0) >= 1280) await expect(dm.locator('.npc-turn')).toContainText('Mara');
  await program.shot('npcs-turn');
  await openSection(player, /Battaglia|Combat/);
  await expect(player.locator('.fighter')).toHaveCount(2);
  await expect(player.locator('body')).not.toContainText('Mara');
  await program.shot('npcs-player-hidden', player);

  await mara.getByRole('button', { name: either('Edit Mara', 'Modifica Mara') }).click();
  await dm.getByLabel(/Players see|I giocatori vedono/).selectOption('band');
  await program.shot('npcs-reveal');
  await dm.keyboard.press('Escape');
  await dm.getByRole('checkbox', { name: /Mara/ }).check();
  await openTargets(dm);
  await dm.getByLabel(either('The same for all', 'Uguale per tutti')).fill('5');
  await dm.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(player.locator('.fighter', { hasText: 'Mara' })).toContainText(/Bloodied|Sanguinante/);
  await expect(player.locator('.fighter', { hasText: 'Mara' })).not.toContainText(/\d\/\d/);
  await program.shot('npcs-player-band', player);
  await openSection(player, /Cronologia|History/);
  await expect(player.locator('main')).toContainText('Mara');
  await program.shot('npcs-player-history', player);

  // Where there is no room beside the order, its name opens what it can do.
  await dm.setViewportSize({ width: 390, height: 800 });
  await program.shot('npcs-phone');
  await mara.getByRole('button', { name: /^(Stat block of Mara|Statistiche di Mara|.*Mara.*)$/ }).filter({ hasText: 'Mara' }).click();
  await dialog.getByRole('radio', { name: either('Reaction', 'Reazione') }).click();
  await program.shot('npcs-phone-actions');
  await dm.keyboard.press('Escape');

  // At 0 hit points it does nothing: its death saves take the place of its actions.
  await dm.getByRole('checkbox', { name: /Mara/ }).check();
  await openTargets(dm);
  await dm.getByLabel(either('The same for all', 'Uguale per tutti')).fill('5');
  await dm.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await mara.getByRole('button', { name: /^(Stat block of Mara|Statistiche di Mara|.*Mara.*)$/ }).filter({ hasText: 'Mara' }).click();
  await expect(dialog).toContainText(/Unconscious|Privo di sensi/);
  await expect(dialog.getByRole('radio', { name: either('Reaction', 'Reazione') })).toHaveCount(0);
  await program.shot('npcs-phone-down');
});
